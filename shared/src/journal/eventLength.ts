/**
 * The length of an event (ADR-2027-01-01-rs6 rule 4): `90m` is 90 minutes,
 * `2d` is two whole days, which have no time of day.
 */

import { addDaysToKey } from "../kernel/dateKey.ts";

interface EventLength {
  count: number;
  unit: "m" | "d";
}

const LENGTH_RE = /^([1-9]\d{0,5})([md])$/;
const MINUTES_OF_DAY = 1440;

export function readEventLength(value: unknown): EventLength | null {
  const match = typeof value === "string" ? LENGTH_RE.exec(value) : null;
  if (!match) return null;
  return { count: Number(match[1]), unit: match[2] as EventLength["unit"] };
}

/** True for a length in the exact form that a day file holds. */
export function isEventLength(value: unknown): value is string {
  return readEventLength(value) !== null;
}

/** True for an event of whole days, whose time of day says nothing. */
export function isWholeDays(duration: string | null | undefined): boolean {
  return readEventLength(duration)?.unit === "d";
}

function minutesOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

/**
 * The last day of an event that starts on `date` at `time`. An event that ends
 * at midnight does not touch the day after.
 */
export function lastDayOf(
  date: string,
  time: string | null,
  duration: string | null | undefined,
): string {
  const length = readEventLength(duration);
  if (!length) return date;
  if (length.unit === "d") return addDaysToKey(date, length.count - 1);
  const end = minutesOf(time ?? "00:00") + length.count;
  return addDaysToKey(date, Math.floor((end - 1) / MINUTES_OF_DAY));
}

/** The time `HH:MM` at which an event ends, or `null` for whole days or no length. */
export function endTimeOf(
  time: string | null,
  duration: string | null | undefined,
): string | null {
  const length = readEventLength(duration);
  if (!time || length?.unit !== "m") return null;
  const end = (minutesOf(time) + length.count) % MINUTES_OF_DAY;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(end / 60))}:${pad(end % 60)}`;
}
