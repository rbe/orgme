/** Converts between an instant and the date and time on a clock of a zone. */

export interface WallTime {
  /** `YYYY-MM-DD` */
  date: string;
  /** `HH:MM` */
  time: string;
}

const MINUTE_MS = 60_000;

/** True for a zone that this Node knows, such as `Europe/Berlin`. */
export function isTimeZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || zone === "") return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const formats = new Map<string, Intl.DateTimeFormat>();

function formatOf(zone: string): Intl.DateTimeFormat {
  const known = formats.get(zone);
  if (known) return known;
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  formats.set(zone, format);
  return format;
}

export function wallTimeOf(instant: Date, zone: string): WallTime {
  const parts = Object.fromEntries(
    formatOf(zone)
      .formatToParts(instant)
      .map(({ type, value }) => [type, value]),
  );
  return {
    date: `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

/** The wall time read as if the zone were UTC. */
function asUtc({ date, time }: WallTime): number {
  return Date.parse(`${date}T${time}:00Z`);
}

/**
 * The instant at which the clock of `zone` shows `wall`. In the hour that the
 * clock skips in spring, it is the same time after the change.
 */
export function instantOf(wall: WallTime, zone: string): Date {
  const wanted = asUtc(wall);
  const offsetAt = (ms: number) =>
    asUtc(wallTimeOf(new Date(ms), zone)) -
    Math.floor(ms / MINUTE_MS) * MINUTE_MS;
  const first = wanted - offsetAt(wanted);
  const second = wanted - offsetAt(first);
  const isShown = asUtc(wallTimeOf(new Date(second), zone)) === wanted;
  return new Date(isShown ? second : Math.max(first, second));
}
