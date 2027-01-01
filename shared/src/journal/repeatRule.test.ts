// id: ADR-2027-01-01-6ey
import { describe, expect, it } from "vitest";
import { parseCapture } from "./captureParser.ts";
import {
  isRepeatRule,
  nextDeadline,
  repeatRuleOfPhrase,
} from "./repeatRule.ts";

describe("isRepeatRule", () => {
  it.each(["1d", "2w", "1m", "99y", "1m@31", "1y@29"])("takes %s", (rule) => {
    expect(isRepeatRule(rule)).toBe(true);
  });

  it.each(["", "0m", "100d", "m", "1x", "1w@31", "1m@28", "1m deleted=1", 1])(
    "refuses %s",
    (rule) => {
      expect(isRepeatRule(rule)).toBe(false);
    },
  );
});

describe("nextDeadline", () => {
  it.each([
    ["2026-12-31", "1d", "2027-01-01", "1d"],
    ["2026-12-25", "2w", "2027-01-08", "2w"],
    ["2026-12-01", "1m", "2027-01-01", "1m"],
    ["2026-11-15", "3m", "2027-02-15", "3m"],
    ["2027-03-10", "1y", "2028-03-10", "1y"],
  ])("moves %s by %s to %s", (from, rule, deadline, repeat) => {
    expect(nextDeadline(from, rule)).toEqual({ deadline, repeat });
  });

  it("comes back to the 31st after a shorter month", () => {
    const february = nextDeadline("2027-01-31", "1m");
    expect(february).toEqual({ deadline: "2027-02-28", repeat: "1m@31" });
    expect(nextDeadline("2027-02-28", "1m@31")).toEqual({
      deadline: "2027-03-31",
      repeat: "1m@31",
    });
  });

  it("comes back to 29 February in the next leap year", () => {
    expect(nextDeadline("2028-02-29", "1y")).toEqual({
      deadline: "2029-02-28",
      repeat: "1y@29",
    });
    expect(nextDeadline("2031-02-28", "1y@29")?.deadline).toBe("2032-02-29");
  });

  it("has no answer without a rule", () => {
    expect(nextDeadline("2027-01-01", "often")).toBeNull();
  });
});

describe("repeatRuleOfPhrase", () => {
  it.each([
    ["pay rent every month", "1m"],
    ["Every 2 weeks: water the plants", "2w"],
    ["Miete zahlen jeden Monat", "1m"],
    ["Jede Woche Müll rausbringen", "1w"],
    ["Filter wechseln alle 6 Monate.", "6m"],
    ["tax every quarter", "3m"],
    ["[ ] every year check the heating", "1y"],
  ])("reads %s", (text, rule) => {
    expect(repeatRuleOfPhrase(text)).toBe(rule);
  });

  it.each([
    "We talk every week about the garden",
    "Every monthly report is late",
    "monthly report",
    "every 50 quarters",
    "first line\nevery month",
  ])("leaves %s alone", (text) => {
    expect(repeatRuleOfPhrase(text)).toBeNull();
  });
});

describe("parseCapture with a repetition", () => {
  it.each([
    ["Pay rent !monthly", "1m"],
    ["Blumen gießen !wöchentlich", "1w"],
    ["Blumen gießen !täglich", "1d"],
    ["Trash !2w", "2w"],
  ])("makes a task of %s and takes the marker out", (text, repeat) => {
    const parsed = parseCapture(text);
    expect(parsed).toMatchObject({ type: "task", repeat });
    expect(parsed.content).not.toContain("!");
  });

  it("reads a repetition and a deadline together", () => {
    expect(parseCapture("Pay rent !monthly !2027-02-01")).toMatchObject({
      content: "Pay rent",
      repeat: "1m",
      deadline: "2027-02-01",
    });
  });

  it("keeps a phrase in the text and leaves the type to the server", () => {
    expect(parseCapture("pay rent every month")).toMatchObject({
      content: "pay rent every month",
      type: "note",
      repeat: "1m",
    });
  });

  it("gives an event no repetition and keeps its text", () => {
    const parsed = parseCapture("event: choir !weekly every week");
    expect(parsed.type).toBe("event");
    expect(parsed.repeat).toBeUndefined();
    expect(parsed.content).toBe("event: choir !weekly every week");
  });
});
