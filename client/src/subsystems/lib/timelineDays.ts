/**
 * The days of the subsystem records that one page of the OrgMe timeline
 * shows (ADR-0025 decision 13, rule 14 of rbe/orgme-contract). A page of
 * journal entries covers the days from its oldest entry to its upper day.
 * The next older page ends on the day before, so a subsystem record shows on
 * one page only, and no day falls between two pages.
 */

import { addDaysToKey } from "../../../../shared/src/kernel/dateKey.ts";

/** The lower day of the last page, when no older journal page follows. */
export const EARLIEST_DAY = "1970-01-01";

export interface PageDays {
  from: string;
  to: string;
}

/**
 * The days of one page. `to` is the upper day of the page. A full page ends
 * at its oldest entry; the last page reaches back to `EARLIEST_DAY`.
 */
export function pageDays(
  entryDates: readonly string[],
  fullPage: boolean,
  to: string,
): PageDays {
  if (!fullPage) return { from: EARLIEST_DAY, to };
  const oldest = entryDates.reduce((a, b) => (b < a ? b : a), to);
  return { from: oldest, to };
}

/** The upper day of the first page: today, or a later day of an entry. */
export function firstPageTo(
  entryDates: readonly string[],
  today: string,
): string {
  return entryDates.reduce((a, b) => (b > a ? b : a), today);
}

/** The upper day of the next older page. */
export function nextPageTo(days: PageDays): string {
  return addDaysToKey(days.from, -1);
}
