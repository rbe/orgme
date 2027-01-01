// id: ADR-2027-01-01-rs6
import { describe, expect, it } from "vitest";
import type { SyncedEvent } from "../../../../shared/src/calendar/icloudTypes.ts";
import {
  changedEventIcs,
  newEventIcs,
  readEvent,
  shownDatesOf,
} from "./icsEvent.ts";

const ZONE = "Europe/Berlin";
const RANGE = { from: "2027-03-01", to: "2027-04-30" };

const BERLIN_RULES = [
  "BEGIN:VTIMEZONE",
  "TZID:Europe/Berlin",
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0200",
  "DTSTART:19810329T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0100",
  "DTSTART:19961027T030000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
];

const vevent = (...lines: string[]) => [
  "BEGIN:VEVENT",
  "UID:u1",
  "SUMMARY:Probe",
  ...lines,
  "END:VEVENT",
];

const calendar = (...lines: string[]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR"].join("\r\n");

function single(ics: string, zone = ZONE): SyncedEvent {
  const read = readEvent(ics, zone);
  if (read.kind !== "single") throw new Error("shown");
  return read.event;
}

const event = (more: Partial<SyncedEvent> = {}): SyncedEvent => ({
  title: "Probe",
  notes: "",
  date: "2027-03-10",
  time: "10:00",
  length: "60m",
  ...more,
});

describe("the time of an event", () => {
  it.each([
    ["in UTC", ["DTSTART:20270310T090000Z", "DTEND:20270310T100000Z"]],
    [
      "in a zone without its rules",
      [
        "DTSTART;TZID=America/New_York:20270310T040000",
        "DTEND;TZID=America/New_York:20270310T050000",
      ],
    ],
    ["without a zone", ["DTSTART:20270310T100000", "DURATION:PT1H"]],
  ])("is read %s", (_name, lines) => {
    expect(single(calendar(...vevent(...lines)))).toEqual(event());
  });

  it("is read with the rules of its zone, in another zone", () => {
    const ics = calendar(
      ...BERLIN_RULES,
      ...vevent(
        "DTSTART;TZID=Europe/Berlin:20270710T100000",
        "DTEND;TZID=Europe/Berlin:20270710T113000",
      ),
    );
    expect(single(ics, "America/New_York")).toEqual(
      event({ date: "2027-07-10", time: "04:00", length: "90m" }),
    );
  });

  it("is whole days without a time", () => {
    const ics = calendar(
      ...vevent("DTSTART;VALUE=DATE:20270327", "DTEND;VALUE=DATE:20270329"),
    );
    expect(single(ics)).toEqual(
      event({ date: "2027-03-27", time: "00:00", length: "2d" }),
    );
  });
});

describe("writing an event", () => {
  it.each([
    event(),
    event({ notes: "Zeile 1\nZeile 2; mit, Zeichen\\" }),
    event({ time: "00:00", length: "3d" }),
    event({ date: "2027-03-28", time: "01:30", length: "90m" }),
  ])("reads back what it wrote", (written) => {
    expect(single(newEventIcs("u1", written, ZONE))).toEqual(written);
  });

  it("gives an event without a length one hour", () => {
    const ics = newEventIcs("u1", event({ length: null }), ZONE);
    expect(single(ics).length).toBe("60m");
  });

  it("keeps the zone, the alarm, and an unknown length", () => {
    const ics = calendar(
      ...BERLIN_RULES,
      ...vevent(
        "DTSTART;TZID=Europe/Berlin:20270310T100000",
        "DTEND;TZID=Europe/Berlin:20270310T120000",
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        "TRIGGER:-PT15M",
        "END:VALARM",
      ),
    );
    const after = event({ date: "2027-04-02", length: null });
    const changed = changedEventIcs(ics, single(ics), after, ZONE);
    expect(changed).toContain("DTSTART;TZID=Europe/Berlin:20270402T100000");
    expect(changed).toContain("TRIGGER:-PT15M");
    expect(single(changed)).toEqual({ ...after, length: "120m" });
  });

  it("keeps an event without a length as short as it was", () => {
    const ics = calendar(
      ...vevent("DTSTART:20270310T090000Z", "DTEND:20270310T090000Z"),
    );
    const before = single(ics);
    expect(before.length).toBeNull();
    const after = { ...before, time: "15:00" };
    expect(single(changedEventIcs(ics, before, after, ZONE))).toEqual(after);
  });

  it("gives whole days that got a time one hour", () => {
    const days = event({ time: "00:00", length: "2d" });
    const ics = newEventIcs("u1", days, ZONE);
    const after = event({ time: "15:00", length: null });
    expect(single(changedEventIcs(ics, days, after, ZONE))).toEqual(
      event({ time: "15:00" }),
    );
  });

  it("keeps the instant when a zone has no rules", () => {
    const ics = calendar(
      ...vevent(
        "DTSTART;TZID=America/New_York:20270310T040000",
        "DTEND;TZID=America/New_York:20270310T050000",
      ),
    );
    const after = event({ time: "12:00" });
    const changed = changedEventIcs(ics, single(ics), after, ZONE);
    expect(changed).toContain("DTSTART:20270310T110000Z");
  });

  it("changes a timed event to whole days and back", () => {
    const timed = newEventIcs("u1", event(), ZONE);
    const days = event({ time: "00:00", length: "2d" });
    const asDays = changedEventIcs(timed, event(), days, ZONE);
    expect(single(asDays)).toEqual(days);
    expect(single(changedEventIcs(asDays, days, event(), ZONE))).toEqual(
      event(),
    );
  });
});

describe("an event that is only shown", () => {
  it("gives each date of a series, also over the change of the clock", () => {
    const ics = calendar(
      ...BERLIN_RULES,
      ...vevent(
        "DTSTART;TZID=Europe/Berlin:20270315T180000",
        "DTEND;TZID=Europe/Berlin:20270315T190000",
        "RRULE:FREQ=WEEKLY;COUNT=5",
        "EXDATE;TZID=Europe/Berlin:20270322T180000",
      ),
      ...vevent(
        "RECURRENCE-ID;TZID=Europe/Berlin:20270405T180000",
        "DTSTART;TZID=Europe/Berlin:20270406T200000",
        "DTEND;TZID=Europe/Berlin:20270406T210000",
      ),
    );
    expect(readEvent(ics, ZONE)).toMatchObject({
      kind: "shown",
      reason: "series",
    });
    const dates = shownDatesOf(ics, RANGE, ZONE);
    expect(dates.map(({ date, time }) => `${date} ${time}`)).toEqual([
      "2027-03-15 18:00",
      "2027-03-29 18:00",
      "2027-04-06 20:00",
      "2027-04-12 18:00",
    ]);
  });

  it("ends a series without an end at the range", () => {
    const ics = calendar(
      ...vevent("DTSTART;VALUE=DATE:20200101", "RRULE:FREQ=MONTHLY"),
    );
    expect(shownDatesOf(ics, RANGE, ZONE).map(({ date }) => date)).toEqual([
      "2027-03-01",
      "2027-04-01",
    ]);
  });

  it("gives no date for a cancelled event", () => {
    const ics = calendar(
      ...vevent("DTSTART:20270310T090000Z", "STATUS:CANCELLED"),
    );
    expect(readEvent(ics, ZONE).kind).toBe("shown");
    expect(shownDatesOf(ics, RANGE, ZONE)).toEqual([]);
  });
});
