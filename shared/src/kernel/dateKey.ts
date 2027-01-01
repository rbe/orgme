/**
 * Calendar-date keys (`YYYY-MM-DD`) and month keys (`YYYY-MM`).
 *
 * Invariants (`ORGME-DATE-UTC`; `git log --grep` for the history):
 *
 * 1. A `YYYY-MM-DD` key is a **calendar** date — it carries no time zone and no
 *    instant. It must never be round-tripped through an absolute timestamp that
 *    a different offset could re-interpret.
 * 2. Deriving "today" from the clock uses **local** time (`localDateKey`). The
 *    `new Date().toISOString().slice(0, 10)` idiom is the UTC calendar date and
 *    is wrong for the user's day in every zone but UTC.
 * 3. Arithmetic on keys is done on the key's own year/month/day via `Date.UTC`
 *    (fixed 86 400 s days, no DST, no local offset) and yields a key again.
 *    Never re-enter the local clock in the middle of a key computation.
 */

/** A calendar date, `YYYY-MM-DD`. */
type DateString = string;

/** A month, `YYYY-MM`. */
type MonthKey = string;

const MS_DAY = 86_400_000;

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** Local calendar date of `d` (defaults to now) as `YYYY-MM-DD`. */
export function localDateKey(d: Date = new Date()): DateString {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Local calendar month of `d` (defaults to now) as `YYYY-MM`. */
export function localMonthKey(d: Date = new Date()): MonthKey {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

/** The naive `/^\d{4}-\d{2}$/` also accepts `2026-00` and `2026-13`. */
const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * True for a `YYYY-MM-DD` key that names a **real** calendar day.
 *
 * The shape alone is not enough: `2026-02-30` and `2026-13-45` both match
 * `\d{4}-\d{2}-\d{2}`. Checked through `Date.UTC` so no local offset or DST
 * can shift the day being tested (see the invariants at the top of this file).
 */
export function isDateKey(value: unknown): value is DateString {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const y = Number(value.slice(0, 4));
  const m = Number(value.slice(5, 7));
  const d = Number(value.slice(8, 10));
  const probe = new Date(Date.UTC(y, m - 1, d));
  return (
    probe.getUTCFullYear() === y &&
    probe.getUTCMonth() === m - 1 &&
    probe.getUTCDate() === d
  );
}

/** True for a well-formed `YYYY-MM` month key (month 01-12). */
export function isMonthKey(value: unknown): value is MonthKey {
  return typeof value === "string" && MONTH_KEY_RE.test(value);
}

function partsOf(key: DateString): [number, number, number] {
  return [+key.slice(0, 4), +key.slice(5, 7), +key.slice(8, 10)];
}

/**
 * Build a key from calendar parts, using the same overflow semantics as
 * `Date.prototype.setMonth` / `setFullYear` (month 13 → next January,
 * day 32 → next month). Computed in UTC so no local offset can shift it.
 */
function keyOf(year: number, month1: number, day: number): DateString {
  const d = new Date(Date.UTC(year, month1 - 1, day));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** `key` shifted by `n` calendar days. DST-safe: never touches local time. */
export function addDaysToKey(key: DateString, n: number): DateString {
  const [y, m, d] = partsOf(key);
  return keyOf(y, m, d + n);
}

/** Whole calendar days from `a` to `b` (negative if `b` is earlier). */
export function diffDaysBetweenKeys(a: DateString, b: DateString): number {
  const [ay, am, ad] = partsOf(a);
  const [by, bm, bd] = partsOf(b);
  return (Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / MS_DAY;
}
