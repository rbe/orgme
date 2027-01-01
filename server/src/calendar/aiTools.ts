import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { getStore, type EntryRow } from "../core/store.ts";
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

/** The date the calendar shows the entry on within the range, or `null`. */
function dateInRange(e: EntryRow, from: string, to: string): string | null {
  const inRange = (d: string | null) => (d && d >= from && d <= to ? d : null);
  return (
    (e.type === "event" ? inRange(e.date) : null) ??
    inRange(e.deadline) ??
    inRange(e.follow_up)
  );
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
      return JSON.stringify(calendarRowsForAI(from, to));
    },
    {
      name: "list_events",
      description:
        "Calendar entries between two dates (inclusive, at most 92 days): events on their date, tasks on their deadline or follow-up date. At most 50 rows, oldest first.",
      schema: z.object({ from: dateKeySchema, to: dateKeySchema }),
    },
  );
  return [listEvents];
}
