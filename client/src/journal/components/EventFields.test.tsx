// id: ADR-2027-01-01-rs6
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Entry } from "../../core/lib/api.ts";
import { chooseLanguage } from "../../core/lib/language.ts";
import { EntryCard } from "./EntryCard.tsx";

const EVENT: Entry = {
  id: "e1",
  date: "2027-03-04",
  time: "09:00",
  type: "event",
  content: "Zahnarzt",
  status: "open",
  priority: null,
  complexity: null,
  deadline: null,
  follow_up: null,
  repeat: null,
  duration: "90m",
  last_day: null,
  location: "Praxis Nord",
  deleted: 0,
  created_at: "",
  updated_at: "",
  file_path: "2027-03-04.md",
  entities: [],
};

beforeEach(() => chooseLanguage("de"));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(over: Partial<Entry> = {}) {
  const puts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PUT") puts.push(JSON.parse(String(init.body)));
      return Response.json({});
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <EntryCard entry={{ ...EVENT, ...over }} />
    </QueryClientProvider>,
  );
  return puts;
}

const edit = () =>
  fireEvent.click(screen.getByRole("button", { name: "Eintrag bearbeiten" }));

const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const wholeDays = () =>
  fireEvent.click(screen.getByRole("checkbox", { name: "Ganztägig" }));

async function save(puts: Record<string, unknown>[]) {
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  const { content: _content, ...rest } = puts[0];
  return rest;
}

describe("the event on its card", () => {
  it("shows the time with its end and the place", () => {
    show();
    expect(screen.getByText("09:00–10:30")).toBeTruthy();
    expect(screen.getByText("Praxis Nord")).toBeTruthy();
  });

  it("shows whole days with the last day", () => {
    show({ duration: "3d", time: "00:00", last_day: "2027-03-06" });
    expect(screen.getByText("ganztägig, bis 6. März 2027")).toBeTruthy();
  });

  it("stays an event in the preview without a marker in the text", () => {
    show();
    edit();
    expect(screen.queryByText(/wird beim Speichern zu/)).toBeNull();
  });
});

describe("the fields of an event", () => {
  it("sends neither time nor length when they stay", async () => {
    const puts = show();
    edit();
    expect(await save(puts)).toEqual({});
  });

  it("sends the time and the length that changed", async () => {
    const puts = show();
    edit();
    change("Uhrzeit", "10:15");
    change("Länge in Minuten", "45");
    expect(await save(puts)).toEqual({ time: "10:15", duration: "45m" });
  });

  it("sends nothing for a length that is not known", async () => {
    const puts = show({ duration: null });
    edit();
    expect(
      (screen.getByLabelText("Länge in Minuten") as HTMLInputElement).value,
    ).toBe("");
    expect(await save(puts)).toEqual({});
  });

  it("makes one whole day of an event", async () => {
    const puts = show();
    edit();
    wholeDays();
    expect(screen.queryByLabelText("Uhrzeit")).toBeNull();
    expect(await save(puts)).toEqual({ duration: "1d" });
  });

  it("sends the number of whole days", async () => {
    const puts = show({ duration: "2d", time: "00:00" });
    edit();
    change("Anzahl Tage", "4");
    expect(await save(puts)).toEqual({ duration: "4d" });
  });

  it("clears the days when the event gets a time of day", async () => {
    const puts = show({ duration: "2d", time: "00:00" });
    edit();
    wholeDays();
    change("Uhrzeit", "08:00");
    expect(await save(puts)).toEqual({ time: "08:00", duration: "" });
  });
});
