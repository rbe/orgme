/** Reads and writes the iCalendar text of an event, on `ical.js`. */

import ICAL from "ical.js";
import type {
  ICloudDate,
  SyncedEvent,
} from "../../../../shared/src/calendar/icloudTypes.ts";
import {
  isWholeDays,
  lastDayOf,
  readEventLength,
} from "../../../../shared/src/journal/eventLength.ts";
import {
  addDaysToKey,
  diffDaysBetweenKeys,
} from "../../../../shared/src/kernel/dateKey.ts";
import { plainEventText } from "./eventText.ts";
import {
  instantOf,
  isTimeZone,
  wallTimeOf,
  type WallTime,
} from "./zonedTime.ts";

/** The days that a sync covers, both included. */
export interface DayRange {
  from: string;
  to: string;
}

/** A single event, which syncs both ways. */
interface SingleEvent {
  kind: "single";
  uid: string;
  event: SyncedEvent;
  location: string | null;
}

/** A series, an invitation, or a cancelled event, which OrgMe never changes. */
interface ShownEvent {
  kind: "shown";
  reason: "series" | "invitation";
  title: string;
}

export type ReadEvent = SingleEvent | ShownEvent;

/** A series beyond these limits counts as unreadable. */
const MAX_SERIES_STEPS = 50_000;
const MAX_SERIES_DATES = 20_000;
const DEFAULT_MINUTES = 60;
const MINUTE_MS = 60_000;

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

function calendarOf(ics: string): ICAL.Component {
  return new ICAL.Component(ICAL.parse(ics));
}

function isFloating(time: ICAL.Time): boolean {
  return time.zone === ICAL.Timezone.localTimezone;
}

/** What the clock of the event itself shows. */
function ownClock(time: ICAL.Time): WallTime {
  return {
    date: `${pad(time.year, 4)}-${pad(time.month)}-${pad(time.day)}`,
    time: time.isDate ? "00:00" : `${pad(time.hour)}:${pad(time.minute)}`,
  };
}

/** `time` on a clock in `zone`. A time without a zone stays as it is. */
function clockIn(time: ICAL.Time, zone: string): WallTime {
  return time.isDate || isFloating(time)
    ? ownClock(time)
    : wallTimeOf(new Date(time.toUnixTime() * 1000), zone);
}

function lengthOf(start: ICAL.Time, end: ICAL.Time): string | null {
  if (start.isDate) {
    const days = diffDaysBetweenKeys(ownClock(start).date, ownClock(end).date);
    return `${Math.max(days, 1)}d`;
  }
  const minutes = Math.round((end.toUnixTime() - start.toUnixTime()) / 60);
  return readEventLength(`${minutes}m`) ? `${minutes}m` : null;
}

const textOf = (component: ICAL.Component, name: string): string => {
  const value = component.getFirstPropertyValue(name);
  return typeof value === "string" ? value : "";
};

/**
 * The start. Some programs name a zone such as `Europe/Berlin` and leave out
 * its rules, and ical.js then reads a time without a zone.
 */
function startIn(vevent: ICAL.Component, start: ICAL.Time, zone: string) {
  const named = vevent.getFirstProperty("dtstart")?.getParameter("tzid");
  const own = ownClock(start);
  return !start.isDate && isFloating(start) && isTimeZone(named)
    ? wallTimeOf(instantOf(own, named), zone)
    : clockIn(start, zone);
}

function readOne(
  vevent: ICAL.Component,
  zone: string,
  start: ICAL.Time,
  end: ICAL.Time,
): { event: SyncedEvent; location: string | null } {
  return {
    event: {
      ...plainEventText(
        textOf(vevent, "summary"),
        textOf(vevent, "description"),
      ),
      ...startIn(vevent, start, zone),
      length: lengthOf(start, end),
    },
    location: textOf(vevent, "location").trim() || null,
  };
}

const SERIES_PROPS = ["rrule", "rdate", "exrule", "recurrence-id"];
const GUEST_PROPS = ["attendee", "organizer"];

function shownReason(vevents: ICAL.Component[]): ShownEvent["reason"] | null {
  const has = (names: string[]) =>
    vevents.some((v) => names.some((name) => v.hasProperty(name)));
  if (has(GUEST_PROPS)) return "invitation";
  if (vevents.length !== 1 || has(SERIES_PROPS)) return "series";
  return null;
}

const isCancelled = (vevent: ICAL.Component) =>
  textOf(vevent, "status").toUpperCase() === "CANCELLED";

/** Reads the event in `ics`. Throws when the text is no event. */
export function readEvent(ics: string, zone: string): ReadEvent {
  const vevents = calendarOf(ics).getAllSubcomponents("vevent");
  if (!vevents[0]?.hasProperty("dtstart")) throw new Error("No event");
  const reason = shownReason(vevents);
  if (reason || isCancelled(vevents[0])) {
    const { title } = plainEventText(textOf(vevents[0], "summary"), "");
    return { kind: "shown", reason: reason ?? "series", title };
  }
  const { startDate, endDate } = new ICAL.Event(vevents[0]);
  return {
    kind: "single",
    uid: textOf(vevents[0], "uid"),
    ...readOne(vevents[0], zone, startDate, endDate),
  };
}

type ShownDate = Omit<ICloudDate, "calendar" | "reason">;

function shownDate(
  vevent: ICAL.Component,
  zone: string,
  start: ICAL.Time,
  end: ICAL.Time,
): ShownDate {
  const { event, location } = readOne(vevent, zone, start, end);
  const { title, date, time, length } = event;
  const lastDay = lastDayOf(date, time, length);
  return { title, date, time, length, lastDay, location };
}

/** The dates of a series until `range.to`, each with its own changes. */
function seriesDates(
  master: ICAL.Component,
  range: DayRange,
  zone: string,
): ShownDate[] {
  const series = new ICAL.Event(master);
  const dates: ShownDate[] = [];
  const iterator = series.iterator();
  for (let step = 0; ; step++) {
    if (step > MAX_SERIES_STEPS || dates.length > MAX_SERIES_DATES)
      throw new RangeError("The series has too many dates");
    const next = iterator.next();
    if (!next || clockIn(next, zone).date > range.to) break;
    const { item, startDate, endDate } = series.getOccurrenceDetails(next);
    if (!isCancelled(item.component))
      dates.push(shownDate(item.component, zone, startDate, endDate));
  }
  return dates;
}

/** The dates in `range` of an event that OrgMe only shows. */
export function shownDatesOf(
  ics: string,
  range: DayRange,
  zone: string,
): ShownDate[] {
  const vevents = calendarOf(ics).getAllSubcomponents("vevent");
  const master = vevents.find((v) => !v.hasProperty("recurrence-id"));
  const dates =
    master && new ICAL.Event(master).isRecurring()
      ? seriesDates(master, range, zone)
      : vevents
          .filter((v) => !isCancelled(v))
          .map((v) => {
            const { startDate, endDate } = new ICAL.Event(v);
            return shownDate(v, zone, startDate, endDate);
          });
  return dates.filter((d) => d.date <= range.to && d.lastDay >= range.from);
}

// ─── Write ────────────────────────────────────────────────────────────────────

function setTime(vevent: ICAL.Component, name: string, time: ICAL.Time): void {
  vevent.removeAllProperties(name);
  const property = new ICAL.Property(name);
  if (time.isDate) property.resetType("date");
  property.setValue(time);
  const isNamedZone =
    !time.isDate &&
    !isFloating(time) &&
    time.zone !== ICAL.Timezone.utcTimezone;
  if (isNamedZone) property.setParameter("tzid", time.zone.tzid);
  vevent.addProperty(property);
}

const dayTime = (date: string) => ICAL.Time.fromDateString(date);

/** The time in the zone that the event had before, so Apple shows it as before. */
function timeLike(
  before: ICAL.Time | null,
  wall: WallTime,
  addMinutes: number,
  zone: string,
  hasNamedZone: boolean,
): ICAL.Time {
  if (before && !before.isDate && isFloating(before) && !hasNamedZone) {
    const floating = ICAL.Time.fromDateTimeString(
      `${wall.date}T${wall.time}:00`,
    );
    floating.addDuration(ICAL.Duration.fromSeconds(addMinutes * 60));
    return floating;
  }
  const start = instantOf(wall, zone).getTime();
  const instant = new Date(start + addMinutes * MINUTE_MS);
  const utc = ICAL.Time.fromJSDate(instant, true);
  // A named zone without its rules cannot be calculated, so UTC stands there.
  return before && !before.isDate && !isFloating(before)
    ? utc.convertToZone(before.zone)
    : utc;
}

/** The minutes of an event whose length OrgMe does not know, such as none. */
function lengthBefore(vevent: ICAL.Component): number {
  if (!vevent.hasProperty("dtstart")) return DEFAULT_MINUTES;
  const { startDate, endDate } = new ICAL.Event(vevent);
  if (startDate.isDate) return DEFAULT_MINUTES;
  return Math.round((endDate.toUnixTime() - startDate.toUnixTime()) / 60);
}

function setStartAndEnd(
  vevent: ICAL.Component,
  { date, time, length }: SyncedEvent,
  zone: string,
): void {
  const before = vevent.hasProperty("dtstart")
    ? new ICAL.Event(vevent).startDate
    : null;
  const hasNamedZone = vevent.getFirstProperty("dtstart")?.getParameter("tzid");
  const count = readEventLength(length)?.count ?? lengthBefore(vevent);
  vevent.removeAllProperties("duration");
  if (isWholeDays(length)) {
    setTime(vevent, "dtstart", dayTime(date));
    setTime(vevent, "dtend", dayTime(addDaysToKey(date, count)));
    return;
  }
  const at = (minutes: number) =>
    timeLike(before, { date, time }, minutes, zone, Boolean(hasNamedZone));
  setTime(vevent, "dtstart", at(0));
  setTime(vevent, "dtend", at(count));
}

function setText(vevent: ICAL.Component, name: string, text: string): void {
  if (text) vevent.updatePropertyWithValue(name, text);
  else vevent.removeAllProperties(name);
}

/** The iCalendar text of a new event. Without a length it takes one hour. */
export function newEventIcs(
  uid: string,
  event: SyncedEvent,
  zone: string,
): string {
  const calendar = new ICAL.Component("vcalendar");
  calendar.updatePropertyWithValue("version", "2.0");
  calendar.updatePropertyWithValue("prodid", "-//OrgMe//Calendar sync//EN");
  const vevent = new ICAL.Component("vevent");
  calendar.addSubcomponent(vevent);
  vevent.updatePropertyWithValue("uid", uid);
  setTime(vevent, "dtstamp", ICAL.Time.fromJSDate(new Date(), true));
  setText(vevent, "summary", event.title);
  setText(vevent, "description", event.notes);
  setStartAndEnd(vevent, event, zone);
  return calendar.toString();
}

const WHEN = ["date", "time", "length"] as const;

/**
 * `ics` with the changes from `before`, which is the event in it, to `after`.
 * Everything else stays, such as an alarm. A length that is not known in
 * `after` is no change.
 */
export function changedEventIcs(
  ics: string,
  before: SyncedEvent,
  after: SyncedEvent,
  zone: string,
): string {
  const calendar = calendarOf(ics);
  const vevent = calendar.getFirstSubcomponent("vevent");
  if (!vevent) throw new Error("No event");
  // Whole days have no time of day, so a time ends them (rule 4).
  const endsWholeDays = isWholeDays(before.length) && after.time !== "00:00";
  const length = after.length ?? (endsWholeDays ? null : before.length);
  const wanted = { ...after, length };
  if (wanted.title !== before.title) setText(vevent, "summary", wanted.title);
  if (wanted.notes !== before.notes) {
    setText(vevent, "description", wanted.notes);
    vevent.removeAllProperties("x-alt-desc");
  }
  if (WHEN.some((field) => wanted[field] !== before[field]))
    setStartAndEnd(vevent, wanted, zone);
  const now = ICAL.Time.fromJSDate(new Date(), true);
  setTime(vevent, "dtstamp", now);
  setTime(vevent, "last-modified", now);
  const sequence = Number(vevent.getFirstPropertyValue("sequence")) || 0;
  vevent.updatePropertyWithValue("sequence", sequence + 1);
  return calendar.toString();
}
