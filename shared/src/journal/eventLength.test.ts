// id: ADR-2027-01-01-rs6
import { describe, expect, it } from "vitest";
import {
  endTimeOf,
  isEventLength,
  isWholeDays,
  lastDayOf,
} from "./eventLength.ts";

describe("the length of an event", () => {
  it("is a number of minutes or of whole days", () => {
    for (const value of ["90m", "1d", "14d", "999999m"])
      expect(isEventLength(value)).toBe(true);
    for (const value of ["", "0m", "90", "1h", "1d deleted=1", "-5m", null, 90])
      expect(isEventLength(value)).toBe(false);
    expect(isWholeDays("2d")).toBe(true);
    expect(isWholeDays("90m")).toBe(false);
    expect(isWholeDays(null)).toBe(false);
  });

  it("gives the last day, also over midnight and over a month", () => {
    expect(lastDayOf("2027-01-31", "10:00", "2d")).toBe("2027-02-01");
    expect(lastDayOf("2027-01-31", "10:00", "1d")).toBe("2027-01-31");
    expect(lastDayOf("2027-01-31", "23:00", "61m")).toBe("2027-02-01");
    expect(lastDayOf("2027-01-31", "10:00", null)).toBe("2027-01-31");
    expect(lastDayOf("2027-01-31", null, "1440m")).toBe("2027-01-31");
  });

  it("does not touch the day after when the event ends at midnight", () => {
    expect(lastDayOf("2027-01-31", "23:00", "60m")).toBe("2027-01-31");
    expect(endTimeOf("23:00", "60m")).toBe("00:00");
  });

  it("gives an end only to an event with a time and a length", () => {
    expect(endTimeOf("09:30", "45m")).toBe("10:15");
    expect(endTimeOf("09:30", "1d")).toBeNull();
    expect(endTimeOf("09:30", null)).toBeNull();
    expect(endTimeOf(null, "45m")).toBeNull();
  });
});
