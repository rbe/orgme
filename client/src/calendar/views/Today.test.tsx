// id: ADR-0011 ADR-0026
// id: ADR-2027-01-01-6ey ADR-2027-01-01-z9a
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { chooseLanguage } from "../../core/lib/language.ts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Today } from "./Today.tsx";
import { todayStr } from "../../../../shared/src/journal/journalDates.ts";
import { addDaysToKey } from "../../../../shared/src/kernel/dateKey.ts";
import type { Entry } from "../../core/lib/api.ts";

/**
 * „Heute“ reads the journal entries four times: the entries captured today
 * (`?date=`), the entries due today (`?deadline=`), the overdue tasks
 * (`?type=task&dueUntil=`), and the follow-ups (`?followUpUntil=`). It shows overdue tasks, open due entries, follow-ups, today's events once, and the captured list behind a toggle.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function entry(over: Partial<Entry>): Entry {
  return {
    id: "e",
    date: todayStr(),
    time: "09:00",
    type: "note",
    content: "",
    status: null,
    priority: null,
    complexity: null,
    deadline: null,
    follow_up: null,
    repeat: null,
    deleted: 0,
    created_at: "",
    updated_at: "",
    file_path: "",
    entities: [],
    ...over,
  } as Entry;
}

/** Answers `?date=` with `captured` and `?deadline=` with `due`. */
function stubEntries(
  captured: Entry[],
  due: Entry[],
  overdue: Entry[] = [],
  followUps: Entry[] = [],
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const isList =
        url.startsWith("/api/entries") ||
        url.startsWith("/api/calendar/icloud/dates");
      let body: unknown = isList ? [] : {};
      if (url.startsWith("/api/entries?date=")) body = captured;
      else if (url.startsWith("/api/entries?deadline=")) body = due;
      else if (url.includes(`dueUntil=${addDaysToKey(todayStr(), -1)}`))
        body = overdue;
      else if (url.includes(`followUpUntil=${todayStr()}`)) body = followUps;
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => body,
      } as unknown as Response;
    }),
  );
}

function renderToday() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Today />
    </QueryClientProvider>,
  );
}

describe("Today", () => {
  it("lists a task of today that is due today once", async () => {
    const rent = entry({ id: "r", type: "task", content: "Pay rent" });
    stubEntries([rent], [rent]);
    renderToday();
    expect(await screen.findByText("Pay rent")).toBeTruthy();
    expect(screen.queryByText("Heute erfasst")).toBeNull();
  });

  it("shows an overdue task in a section of its own", async () => {
    stubEntries(
      [],
      [],
      [entry({ id: "o", type: "task", status: "open", content: "Pay rent" })],
    );
    renderToday();
    expect(await screen.findByText(/Überfällig/)).toBeTruthy();
    expect(screen.getByText("Pay rent")).toBeTruthy();
    expect(screen.queryByText(/Nichts für heute/)).toBeNull();
  });

  it("lists a follow-up once, and not when its deadline shows it already", async () => {
    const call = entry({ id: "c", content: "Call the landlord" });
    const late = entry({ id: "o", type: "task", content: "Pay rent" });
    stubEntries([call], [], [late], [call, late]);
    renderToday();
    expect(await screen.findByText(/Wiedervorlagen/)).toBeTruthy();
    expect(screen.getAllByText("Call the landlord")).toHaveLength(1);
    expect(screen.getAllByText("Pay rent")).toHaveLength(1);
    expect(screen.queryByText("Heute erfasst")).toBeNull();
    expect(screen.queryByText("Heute nichts fällig.")).toBeNull();
  });

  it("shows the empty text when nothing is captured or due", async () => {
    stubEntries([], []);
    renderToday();
    expect(await screen.findByText(/Nichts für heute\./)).toBeTruthy();
    expect(screen.queryByText("Heute erfasst")).toBeNull();
  });

  it("lists open entries due today and leaves out finished ones", async () => {
    stubEntries(
      [],
      [
        entry({
          id: "t1",
          date: "2026-01-02",
          type: "task",
          status: "open",
          content: "Steuer abgeben",
          deadline: todayStr(),
        }),
        entry({
          id: "t2",
          type: "task",
          status: "finished",
          content: "Schon erledigt",
          deadline: todayStr(),
        }),
      ],
    );
    renderToday();
    expect(await screen.findByText("Steuer abgeben")).toBeTruthy();
    expect(screen.getByText("Heute fällig")).toBeTruthy();
    expect(screen.queryByText("Schon erledigt")).toBeNull();
  });

  it("shows an event of today once, under „Termine“, when it is also due today", async () => {
    const meeting = entry({
      id: "ev1",
      type: "event",
      content: "Zahnarzt",
      deadline: todayStr(),
    });
    stubEntries([meeting], [meeting]);
    renderToday();
    expect(await screen.findByText("Termine")).toBeTruthy();
    expect(screen.queryByText("Heute fällig")).toBeNull();
    expect(screen.getAllByText("Zahnarzt")).toHaveLength(1);
  });

  it("shows a note captured today only behind the „Heute erfasst“ toggle", async () => {
    stubEntries([entry({ id: "n1", content: "Idee für den Garten" })], []);
    renderToday();
    expect(await screen.findByText("Heute nichts fällig.")).toBeTruthy();
    expect(screen.getByText("(1)")).toBeTruthy();
    expect(screen.queryByText("Idee für den Garten")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Heute erfasst/ }));
    expect(screen.getByText("Idee für den Garten")).toBeTruthy();
  });

  it("does not show a failed read as an empty day, and loads again", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    renderToday();
    expect(
      await screen.findByText("Die Einträge konnten nicht geladen werden."),
    ).toBeTruthy();
    stubEntries([], []);
    fireEvent.click(screen.getByRole("button", { name: "Neu laden" }));
    expect(await screen.findByText(/Nichts für heute\./)).toBeTruthy();
  });

  it("shows the read that worked when the other one failed", async () => {
    stubEntries([], [entry({ id: "t1", type: "task", content: "Steuer" })]);
    const inner = fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes("?date=")) throw new Error("offline");
        return inner(input);
      }),
    );
    renderToday();
    expect(
      await screen.findByText("Die Einträge konnten nicht geladen werden."),
    ).toBeTruthy();
    expect(screen.getByText("Steuer")).toBeTruthy();
  });

  it("shows the page in English", async () => {
    stubEntries([entry({ id: "n1", content: "Idea" })], []);
    renderToday();
    await screen.findByText("Heute nichts fällig.");
    act(() => chooseLanguage("en"));
    expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
    expect(screen.getByText("Nothing is due today.")).toBeTruthy();
    localStorage.clear();
  });
});
