// id: ADR-0011 ADR-0026
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { chooseLanguage } from "../../core/lib/language.ts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Calendar } from "./Calendar.tsx";
import { monthStr } from "../../../../shared/src/journal/journalDates.ts";

/**
 * The calendar asks `/api/calendar?month=` for the shown month, marks the
 * days that have a deadline, follow-up or event, and lists the entries of
 * the chosen day in the sidebar.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function offset(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function stubCalendar(events: unknown[]): string[] {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      const body = url.startsWith("/api/calendar") ? events : {};
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => body,
      } as unknown as Response;
    }),
  );
  return urls;
}

function renderCalendar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Calendar />
    </QueryClientProvider>,
  );
}

/** The name of a day says its weekday, its date, and its marks. */
function dayButton(day: number): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(`, ${day}\\. `) });
}

function dayName(day: number): string {
  return dayButton(day).getAttribute("aria-label")!;
}

describe("Calendar", () => {
  it("asks for the previous and the next month and comes back with „Heute“", async () => {
    const month = monthStr();
    const urls = stubCalendar([]);
    renderCalendar();
    await waitFor(() => expect(urls).toContain(`/api/calendar?month=${month}`));
    fireEvent.click(screen.getByLabelText("Vorheriger Monat"));
    await waitFor(() =>
      expect(urls).toContain(`/api/calendar?month=${offset(month, -1)}`),
    );
    fireEvent.click(screen.getByLabelText("Nächster Monat"));
    fireEvent.click(screen.getByLabelText("Nächster Monat"));
    await waitFor(() =>
      expect(urls).toContain(`/api/calendar?month=${offset(month, 1)}`),
    );
    fireEvent.click(screen.getByRole("button", { name: "Heute" }));
    const label = new Date(
      Number(month.slice(0, 4)),
      Number(month.slice(5, 7)) - 1,
      1,
    ).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
    expect(screen.getByText(label)).toBeTruthy();
  });

  it("marks a deadline, a follow-up and an event, and lists the entries of a chosen day", async () => {
    const month = monthStr();
    const base = {
      time: "09:00",
      status: "open",
      priority: null,
      complexity: null,
      deleted: 0,
      created_at: "",
      updated_at: "",
      file_path: "",
      entities: [],
    };
    stubCalendar([
      {
        ...base,
        id: "t1",
        date: `${month}-01`,
        type: "task",
        content: "Antrag abschicken",
        deadline: `${month}-20`,
        follow_up: `${month}-25`,
      },
      {
        ...base,
        id: "ev1",
        date: `${month}-21`,
        type: "event",
        status: null,
        content: "Elternabend",
        deadline: null,
        follow_up: null,
        repeat: null,
      },
    ]);
    renderCalendar();
    await waitFor(() => expect(dayName(20)).toMatch(/, Frist$/));
    expect(dayName(25)).toMatch(/, Wiedervorlage$/);
    expect(dayName(21)).toMatch(/, Termin$/);

    fireEvent.click(dayButton(21));
    expect(dayButton(21).getAttribute("aria-pressed")).toBe("true");
    const entries = screen.getByRole("region");
    expect(entries.textContent).toContain("Elternabend");
    expect(entries.textContent).not.toContain("Antrag abschicken");

    fireEvent.click(dayButton(3));
    expect(entries.textContent).toContain("Nichts hier.");
  });

  it("shows the first day of another month, not the day number chosen before", async () => {
    stubCalendar([]);
    renderCalendar();
    fireEvent.click(dayButton(28));
    fireEvent.click(screen.getByLabelText("Vorheriger Monat"));
    expect(dayButton(28).getAttribute("aria-pressed")).toBe("false");
    expect(dayButton(1).getAttribute("aria-pressed")).toBe("true");
  });

  it("does not show a failed read as an empty month", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    renderCalendar();
    expect(
      await screen.findByText("Die Einträge konnten nicht geladen werden."),
    ).toBeTruthy();
    expect(screen.queryByText("Nichts hier.")).toBeNull();

    stubCalendar([]);
    fireEvent.click(screen.getByRole("button", { name: "Neu laden" }));
    expect(await screen.findByText("Nichts hier.")).toBeTruthy();
    act(() => chooseLanguage("en"));
    expect(screen.getByText("Nothing here.")).toBeTruthy();
  });
});
