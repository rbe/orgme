// id: ADR-0027
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const MODULE = fileURLToPath(new URL("./journalDates.ts", import.meta.url));

/** V8 caches the zone of the process, so each zone gets a process of its own. */
function shownIn(zone: string): string[] {
  const script = `
    import * as dates from ${JSON.stringify(MODULE)};
    console.log(JSON.stringify([
      dates.formatDate("2026-03-15", "en"),
      dates.formatMonth("2026-03", "en"),
      dates.formatWeekday("2026-03-15", "en"),
    ]));`;
  const output = execFileSync(
    process.execPath,
    ["--input-type=module", "-e", script],
    { env: { ...process.env, TZ: zone }, encoding: "utf8" },
  );
  return JSON.parse(output) as string[];
}

describe("a date key", () => {
  it.each(["America/New_York", "Pacific/Midway", "Pacific/Kiritimati"])(
    "shows its own day in %s",
    (zone) => {
      expect(shownIn(zone)).toEqual([
        "15 Mar 2026",
        "March 2026",
        "Sunday 15 March",
      ]);
    },
  );
});
