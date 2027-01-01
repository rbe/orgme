import {
  diffDaysBetweenKeys,
  localDateKey,
  localMonthKey,
} from "../kernel/dateKey.ts";

/** The languages of a moved view (ADR-0026 decision 10). */
type DateLanguage = "de" | "en";

const DATE_LOCALE: Record<DateLanguage, string> = { de: "de-DE", en: "en-GB" };

export function formatDate(
  dateStr: string,
  language: DateLanguage = "de",
): string {
  if (!dateStr) return "";
  // Handle both "YYYY-MM-DD" and full ISO timestamps
  const d = dateStr.includes("T")
    ? new Date(dateStr)
    : new Date(`${dateStr}T00:00:00`);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString(DATE_LOCALE[language], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** The name of a month key (`YYYY-MM`), as "Dezember 2026". */
export function formatMonth(
  month: string,
  language: DateLanguage = "de",
): string {
  return new Date(`${month}-01T00:00:00`).toLocaleDateString(
    DATE_LOCALE[language],
    { month: "long", year: "numeric" },
  );
}

/** A date key with its weekday and no year, as "Donnerstag, 31. Dezember". */
export function formatWeekday(
  dateStr: string,
  language: DateLanguage = "de",
): string {
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString(
    DATE_LOCALE[language],
    { weekday: "long", month: "long", day: "numeric" },
  );
}

/** The short names of the weekdays, Monday first. */
export function weekdayNames(language: DateLanguage = "de"): string[] {
  // 2024-01-01 was a Monday.
  return Array.from({ length: 7 }, (_, i) =>
    new Date(2024, 0, 1 + i).toLocaleDateString(DATE_LOCALE[language], {
      weekday: "short",
    }),
  );
}

const RELATIVE_DAY: Record<
  DateLanguage,
  {
    today: string;
    tomorrow: string;
    yesterday: string;
    ahead: (days: number) => string;
    ago: (days: number) => string;
  }
> = {
  de: {
    today: "heute",
    tomorrow: "morgen",
    yesterday: "gestern",
    ahead: (days) => `in ${days} Tg.`,
    ago: (days) => `vor ${days} Tg.`,
  },
  en: {
    today: "today",
    tomorrow: "tomorrow",
    yesterday: "yesterday",
    // One day has its own word above, so the plural always fits.
    ahead: (days) => `in ${days} days`,
    ago: (days) => `${days} days ago`,
  },
};

export function relativeDate(
  dateStr: string,
  language: DateLanguage = "de",
): string {
  const words = RELATIVE_DAY[language];
  // Calendar-day difference: both sides are date keys, so no `Date` round-trip
  // (a local-midnight subtraction is off by an hour across a DST boundary).
  const diff = diffDaysBetweenKeys(localDateKey(), dateStr.slice(0, 10));

  if (diff === 0) return words.today;
  if (diff === 1) return words.tomorrow;
  if (diff === -1) return words.yesterday;
  if (diff > 0 && diff < 7) return words.ahead(diff);
  if (diff < 0 && diff > -7) return words.ago(-diff);
  return formatDate(dateStr, language);
}

/** Today as a **local** calendar date key (`YYYY-MM-DD`). */
export function todayStr(): string {
  return localDateKey();
}

/** Local calendar month key (`YYYY-MM`). */
export function monthStr(date = new Date()): string {
  return localMonthKey(date);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}
