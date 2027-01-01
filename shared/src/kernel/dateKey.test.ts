// id: ADR-0027
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  isDateKey,
  isMonthKey,
  addDaysToKey,
  diffDaysBetweenKeys,
  localDateKey,
  localMonthKey,
} from "./dateKey.ts";

const DATE_KEY_MODULE = fileURLToPath(new URL("./dateKey.ts", import.meta.url));

/**
 * `process.env.TZ` cannot be changed reliably once V8 has cached the zone, so
 * timezone-sensitive assertions run in a fresh child process with `TZ` set
 * before start. The child imports the module under test directly (Node 24
 * strips the TypeScript types).
 */
function runInTz(tz: string, body: string): string {
  return execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import * as dk from ${JSON.stringify(DATE_KEY_MODULE)};\n${body}`,
    ],
    { env: { ...process.env, TZ: tz }, encoding: "utf8" },
  ).trim();
}

describe("localDateKey", () => {
  it("formats a Date's local calendar parts, zero-padded", () => {
    expect(localDateKey(new Date(2026, 0, 5, 13, 30))).toBe("2026-01-05");
    expect(localDateKey(new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
    expect(localMonthKey(new Date(2026, 2, 9))).toBe("2026-03");
  });

  it("returns the LOCAL day, not the UTC day, at the edges of the day", () => {
    // 2026-03-31 23:30 local. In UTC+14 that instant is already 2026-04-01Z;
    // in UTC-11 it is still 2026-03-31Z but local *midnight-plus* cases invert.
    const body = `
      const local = new Date(2026, 2, 31, 23, 30);
      console.log(JSON.stringify({
        local: dk.localDateKey(local),
        utc: local.toISOString().slice(0, 10),
      }));
    `;
    const plus14 = JSON.parse(runInTz("Pacific/Kiritimati", body));
    expect(plus14.local).toBe("2026-03-31");
    expect(plus14.utc).toBe("2026-03-31"); // 09:30Z — same day here
    const minus11 = JSON.parse(runInTz("Pacific/Midway", body));
    expect(minus11.local).toBe("2026-03-31");
    expect(minus11.utc).toBe("2026-04-01"); // 10:30Z next day — the UTC- bug
  });

  it("agrees with the local clock just after local midnight in UTC+ zones", () => {
    const body = `
      const local = new Date(2026, 3, 1, 0, 30); // 2026-04-01 00:30 local
      console.log(JSON.stringify({
        local: dk.localDateKey(local),
        utc: local.toISOString().slice(0, 10),
      }));
    `;
    const berlin = JSON.parse(runInTz("Europe/Berlin", body));
    expect(berlin.local).toBe("2026-04-01");
    expect(berlin.utc).toBe("2026-03-31"); // the classic CET off-by-one
  });
});

describe("key arithmetic", () => {
  it("adds days across month and year boundaries", () => {
    expect(addDaysToKey("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDaysToKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysToKey("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDaysToKey("2024-02-28", 1)).toBe("2024-02-29"); // leap year
  });

  it("measures whole calendar days, signed", () => {
    expect(diffDaysBetweenKeys("2026-03-01", "2026-03-31")).toBe(30);
    expect(diffDaysBetweenKeys("2026-03-31", "2026-03-01")).toBe(-30);
  });

  it("is idempotent and DST-free across a Europe/Berlin spring-forward", () => {
    // 2026-03-29 02:00 CET → 03:00 CEST. A local-midnight Date round-trip
    // makes that day 23 h long; key arithmetic must not notice.
    const body = `
      const stepwise = (() => { let k = "2026-03-27"; for (let i = 0; i < 5; i++) k = dk.addDaysToKey(k, 1); return k; })();
      console.log(JSON.stringify({
        oneHop: dk.addDaysToKey("2026-03-27", 5),
        stepwise,
        across: dk.diffDaysBetweenKeys("2026-03-28", "2026-03-30"),
        backAndForth: dk.addDaysToKey(dk.addDaysToKey("2026-03-29", 1), -1),
        legacy: Math.abs(
          (new Date("2026-03-30T00:00:00").getTime() -
            new Date("2026-03-28T00:00:00").getTime()) / 86400000,
        ),
      }));
    `;
    const berlin = JSON.parse(runInTz("Europe/Berlin", body));
    expect(berlin.oneHop).toBe("2026-04-01");
    expect(berlin.stepwise).toBe("2026-04-01");
    expect(berlin.across).toBe(2);
    expect(berlin.backAndForth).toBe("2026-03-29");
    // Regression witness: the old local-midnight subtraction lost the DST hour.
    expect(berlin.legacy).toBeCloseTo(1.958, 3);

    const kiritimati = JSON.parse(runInTz("Pacific/Kiritimati", body));
    expect(kiritimati.oneHop).toBe("2026-04-01");
    expect(kiritimati.across).toBe(2);
  });
});

describe("isMonthKey — month 01-12 only", () => {
  it("accepts every real month and both boundaries", () => {
    for (let m = 1; m <= 12; m++) {
      const key = `2026-${String(m).padStart(2, "0")}`;
      expect(isMonthKey(key)).toBe(true);
    }
  });

  it("rejects the months the loose /^\\d{4}-\\d{2}$/ used to let through", () => {
    for (const bad of ["2026-00", "2026-13", "2026-99"]) {
      expect(isMonthKey(bad)).toBe(false);
      expect(/^\d{4}-\d{2}$/.test(bad)).toBe(true); // what the old form allowed
    }
  });

  it("rejects non-strings and malformed shapes", () => {
    for (const bad of [
      undefined,
      null,
      13,
      "",
      "2026",
      "2026-1",
      "2026-012",
      "26-01",
      "2026-01-01",
      " 2026-01",
    ]) {
      expect(isMonthKey(bad)).toBe(false);
    }
  });
});

describe("isDateKey — a real calendar day, not just the shape", () => {
  it("accepts real days, including leap day in a leap year", () => {
    for (const k of ["2026-01-01", "2026-12-31", "2024-02-29", "2026-02-28"]) {
      expect(isDateKey(k)).toBe(true);
    }
  });

  it("rejects shape-valid strings that are not days", () => {
    // All match \d{4}-\d{2}-\d{2}. The capture parser used to store these as
    // deadlines verbatim.
    for (const k of [
      "2026-02-30",
      "2025-02-29",
      "2026-13-01",
      "2026-00-10",
      "2026-04-31",
    ]) {
      expect(isDateKey(k)).toBe(false);
    }
  });

  it("rejects non-strings and wrong shapes", () => {
    for (const k of [
      undefined,
      null,
      20260101,
      "",
      "2026-1-01",
      "2026-01-01T00:00",
      " 2026-01-01",
    ]) {
      expect(isDateKey(k)).toBe(false);
    }
  });
});
