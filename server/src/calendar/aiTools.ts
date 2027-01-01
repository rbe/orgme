import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { getSettings } from "../settings/settings.ts";
import { readShownDates } from "./icloud/syncState.ts";
import { getStore, type EntryRow } from "../core/store.ts";
import { isWholeDays } from "../../../shared/src/journal/eventLength.ts";
import { isDateKey } from "../../../shared/src/kernel/dateKey.ts";

/**
 * Calendar LangChain tool (ADR-0007): read-only. It reads the same rows as
 * `GET /api/calendar` (`store.queryCalendar`), month by month.
 */

const MAX_EVENT_ROWS = 50;
const MAX_RANGE_DAYS = 92;
const DAY_MS = 86_400_000;

const dateKeySchema = z
  .string()
  .max(10)
  .refine(isDateKey, "Date as YYYY-MM-DD")
  .describe("Date as YYYY-MM-DD");

function dayNumber(key: string): number {
  return Date.parse(`${key}T00:00:00Z`) / DAY_MS;
}

/** The months `YYYY-MM` from the month of `from` to the month of `to`. */
function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const lastY = Number(to.slice(0, 4));
  const lastM = Number(to.slice(5, 7));
  while (y < lastY || (y === lastY && m <= lastM)) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

/** The first day of the event within the range, or `null`. */
function eventDayInRange(e: EntryRow, from: string, to: string): string | null {
  if (e.date > to || (e.last_day ?? e.date) < from) return null;
  return e.date < from ? from : e.date;
}

/** The date the calendar shows the entry on within the range, or `null`. */
function dateInRange(e: EntryRow, from: string, to: string): string | null {
  const inRange = (d: string | null) => (d && d >= from && d <= to ? d : null);
  return (
    (e.type === "event" ? eventDayInRange(e, from, to) : null) ??
    inRange(e.deadline) ??
    inRange(e.follow_up)
  );
}

/** The dates of iCloud that OrgMe only shows. They have no entry, so no id. */
function shownRows(from: string, to: string) {
  return readShownDates(getSettings().dataDir)
    .filter(({ date, lastDay }) => date <= to && lastDay >= from)
    .map(({ date, time, length, title, location }) => ({
      date: date < from ? from : date,
      type: "event",
      content: [isWholeDays(length) ? "" : time, title, location ?? ""]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 300),
      onlyInICloud: true,
    }));
}

/** What `list_events` answers: the calendar and the dates of iCloud, oldest first. */
function eventRowsForAI(from: string, to: string) {
  return [...calendarRowsForAI(from, to), ...shownRows(from, to)]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, MAX_EVENT_ROWS);
}

/** Rows of the calendar between `from` and `to`, at most 50, oldest first. */
export function calendarRowsForAI(from: string, to: string) {
  const store = getStore();
  const seen = new Set<string>();
  const rows: { id: string; date: string; type: string; content: string }[] =
    [];
  for (const month of monthsBetween(from, to)) {
    for (const e of store.queryCalendar(month)) {
      if (seen.has(e.id)) continue;
      const date = dateInRange(e, from, to);
      if (!date) continue;
      seen.add(e.id);
      rows.push({
        id: e.id,
        date,
        type: e.type,
        content: e.content.slice(0, 300),
      });
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return rows.slice(0, MAX_EVENT_ROWS);
}

export function createCalendarTools() {
  const listEvents = tool(
    async ({ from, to }) => {
      if (to < from) return JSON.stringify({ error: "`to` is before `from`." });
      if (dayNumber(to) - dayNumber(from) + 1 > MAX_RANGE_DAYS)
        return JSON.stringify({
          error: `The range is longer than ${MAX_RANGE_DAYS} days.`,
        });
      return JSON.stringify(eventRowsForAI(from, to));
    },
    {
      name: "list_events",
      description:
        "Calendar entries between two dates (inclusive, at most 92 days): events on their date, tasks on their deadline or follow-up date. At most 50 rows, oldest first. A row with onlyInICloud is a date of a series or an invitation: it has no id, and only Apple Calendar changes it.",
      schema: z.object({ from: dateKeySchema, to: dateKeySchema }),
    },
  );
  return [listEvents];
}
