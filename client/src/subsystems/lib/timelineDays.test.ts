// id: ADR-0025
import { describe, expect, it } from "vitest";
import {
  EARLIEST_DAY,
  firstPageTo,
  nextPageTo,
  pageDays,
} from "./timelineDays.ts";

describe("the days of subsystem records on one timeline page", () => {
  it("covers a full page from its oldest entry to its upper day", () => {
    const days = pageDays(
      ["2026-12-15", "2026-12-03", "2026-12-09"],
      true,
      "2026-12-15",
    );
    expect(days).toEqual({ from: "2026-12-03", to: "2026-12-15" });
    expect(nextPageTo(days)).toBe("2026-12-02");
  });

  it("reaches back to the earliest day on the last page", () => {
    expect(pageDays(["2026-12-15"], false, "2026-12-15")).toEqual({
      from: EARLIEST_DAY,
      to: "2026-12-15",
    });
    expect(pageDays([], false, "2026-12-15").from).toBe(EARLIEST_DAY);
  });

  it("starts the first page today, or on a later entry", () => {
    expect(firstPageTo(["2026-12-01"], "2026-12-15")).toBe("2026-12-15");
    expect(firstPageTo(["2026-12-20"], "2026-12-15")).toBe("2026-12-20");
  });
});
