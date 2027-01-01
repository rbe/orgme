import type { CalendarEvent } from "../../core/lib/api.ts";

/** Why an entry stands on a day. The calendar shows one mark for each kind. */
export type DayMark = "deadline" | "followUp" | "event";

export const DAY_MARKS: readonly DayMark[] = ["deadline", "followUp", "event"];

export interface CalendarDay {
  /** `YYYY-MM-DD` */
  date: string;
  entries: CalendarEvent[];
  marks: DayMark[];
}

function markDate(entry: CalendarEvent, mark: DayMark): string | null {
  if (mark === "deadline") return entry.deadline;
  if (mark === "followUp") return entry.follow_up;
  return entry.type === "event" ? entry.date : null;
}

/**
 * The entries and the marks of one day. The whole date counts, so an entry
 * that the month lists for its follow-up does not show on the day number of a
 * deadline in another month (ORGME-CALENDAR-OTHER-MONTH).
 */
export function calendarDay(
  date: string,
  monthEntries: readonly CalendarEvent[],
): CalendarDay {
  const isOn = (entry: CalendarEvent, mark: DayMark) =>
    markDate(entry, mark)?.slice(0, 10) === date;
  return {
    date,
    entries: monthEntries.filter((e) => DAY_MARKS.some((m) => isOn(e, m))),
    marks: DAY_MARKS.filter((m) => monthEntries.some((e) => isOn(e, m))),
  };
}

/** The month key `delta` months after `month` (`YYYY-MM`). */
export function offsetMonth(month: string, delta: number): string {
  const [year, number] = month.split("-").map(Number);
  const months = year * 12 + (number - 1) + delta;
  return `${Math.floor(months / 12)}-${String((months % 12) + 1).padStart(2, "0")}`;
}
