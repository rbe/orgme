// id: ADR-2027-01-01-rs6
import { describe, expect, it } from "vitest";
import { instantOf, isTimeZone, wallTimeOf } from "./zonedTime.ts";

const shown = (date: string, time: string, zone: string) =>
  wallTimeOf(instantOf({ date, time }, zone), zone).time;

describe("the instant of a time on the clock", () => {
  it.each([
    ["2027-01-15", "10:00", "Europe/Berlin", "2027-01-15T09:00:00.000Z"],
    ["2027-07-15", "10:00", "Europe/Berlin", "2027-07-15T08:00:00.000Z"],
    ["2027-07-15", "23:30", "America/New_York", "2027-07-16T03:30:00.000Z"],
    ["2027-07-15", "00:00", "Asia/Kolkata", "2027-07-14T18:30:00.000Z"],
  ])("%s %s in %s", (date, time, zone, instant) => {
    expect(instantOf({ date, time }, zone).toISOString()).toBe(instant);
  });

  it.each([
    ["2027-03-28", "Europe/Berlin"],
    ["2027-03-14", "America/New_York"],
  ])("is an hour later in the hour that %s skips in %s", (date, zone) => {
    expect(shown(date, "02:30", zone)).toBe("03:30");
  });
});

it("knows the names of zones", () => {
  expect(isTimeZone("Europe/Berlin")).toBe(true);
  expect(isTimeZone("Mars/Base")).toBe(false);
  expect(isTimeZone(undefined)).toBe(false);
});
