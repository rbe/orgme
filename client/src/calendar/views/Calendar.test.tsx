// id: ADR-0006
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Calendar } from "./Calendar.tsx";
import { monthStr } from "../../../../shared/src/journal/journalDates.ts";

/**
 * The calendar placed an entry on the day number of each of its dates without
 * checking the month: an entry shown in this month for its follow-up also
 * landed on the day number of its deadline from last month
 * (ORGME-CALENDAR-OTHER-MONTH).
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The month before `month` (`YYYY-MM`). */
function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

function stubFetch(events: unknown[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.startsWith("/api/calendar") ? events : {};
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => body,
      } as unknown as Response;
    }),
  );
}

/** The name of a day says its weekday, its date, and its marks. */
function dayName(day: number): string {
  return screen
    .getByRole("button", { name: new RegExp(`, ${day}\\. `) })
    .getAttribute("aria-label")!;
}

describe("ORGME-CALENDAR-OTHER-MONTH: dates from another month stay off the grid", () => {
  it("marks only the follow-up day of an entry whose deadline was last month (old: day 5 was marked too)", async () => {
    const month = monthStr();
    stubFetch([
      {
        id: "e1",
        date: `${previousMonth(month)}-01`,
        time: "09:00",
        type: "task",
        content: "Rechnung nachfassen",
        status: "open",
        priority: null,
        complexity: null,
        deadline: `${previousMonth(month)}-05`,
        follow_up: `${month}-12`,
        deleted: 0,
        created_at: "",
        updated_at: "",
        file_path: "",
        entities: [],
      },
    ]);
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={qc}>
        <Calendar />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(dayName(12)).toContain("Wiedervorlage");
    });
    expect(dayName(5)).not.toMatch(/Frist|Wiedervorlage|Termin/);
  });
});
