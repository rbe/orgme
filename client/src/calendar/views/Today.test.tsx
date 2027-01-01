// id: ADR-0011 ADR-0026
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
import type { Entry } from "../../core/lib/api.ts";

/**
 * „Heute“ reads the journal entries twice: the entries captured today
 * (`?date=`) and the entries due today (`?deadline=`). It shows open due
 * entries, today's events once, and the captured list behind a toggle.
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
    deleted: 0,
    created_at: "",
    updated_at: "",
    file_path: "",
    entities: [],
    ...over,
  } as Entry;
}

/** Answers `?date=` with `captured` and `?deadline=` with `due`. */
function stubEntries(captured: Entry[], due: Entry[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      let body: unknown = {};
      if (url.startsWith("/api/entries?date=")) body = captured;
      else if (url.startsWith("/api/entries?deadline=")) body = due;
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
