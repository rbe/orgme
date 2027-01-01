// id: ADR-2027-01-01-z9a
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { ReminderSettings } from "../../settings/components/ReminderSettings.tsx";
import { useDailyReminder } from "./useDailyReminder.ts";

const SWITCH = "Tägliche Meldung des Browsers";

class FakeNotification {
  static permission = "default";
  static answer = "granted";
  static shown: FakeNotification[] = [];
  static requestPermission = async () =>
    (FakeNotification.permission = FakeNotification.answer);
  onclick: (() => void) | null = null;
  close = vi.fn();
  constructor(
    readonly title: string,
    readonly options: { body: string; tag: string },
  ) {
    FakeNotification.shown.push(this);
  }
}

let due: string[];
let failing: boolean;

function answerDueTasks() {
  return vi.fn(async (input: RequestInfo | URL) => {
    if (failing) throw new Error("offline");
    const isDueRead = String(input).includes("?deadline=");
    return Response.json(
      isDueRead
        ? due.map((content, i) => ({ id: `t${i}`, content, status: "open" }))
        : [],
    );
  });
}

function Page() {
  useDailyReminder();
  return (
    <>
      <p>{useLocation().pathname}</p>
      <ReminderSettings />
    </>
  );
}

function openOrgMe() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/notes"]}>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function turnOn() {
  fireEvent.click(screen.getByRole("switch", { name: SWITCH }));
  await pass(10);
}

const isOn = () =>
  screen.getByRole("switch", { name: SWITCH }).getAttribute("aria-checked");

beforeEach(() => {
  due = ["Pay rent"];
  failing = false;
  FakeNotification.permission = "default";
  FakeNotification.answer = "granted";
  FakeNotification.shown = [];
  vi.useFakeTimers({ now: new Date(2027, 0, 5, 9, 0) });
  vi.stubGlobal("Notification", FakeNotification);
  vi.stubGlobal("fetch", answerDueTasks());
  vi.stubGlobal("focus", vi.fn());
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the message of the day", () => {
  it("is off and reads nothing until the owner turns it on", async () => {
    openOrgMe();
    await pass(120_000);
    expect(isOn()).toBe("false");
    expect(fetch).not.toHaveBeenCalled();
    expect(FakeNotification.shown).toEqual([]);
  });

  it("comes once a day, and a click opens Heute", async () => {
    openOrgMe();
    await turnOn();
    expect(isOn()).toBe("true");
    expect(FakeNotification.shown.map((m) => m.title)).toEqual([
      "Heute offen: 1",
    ]);
    due = ["Pay rent", "Added later"];
    await pass(180_000);
    expect(FakeNotification.shown).toHaveLength(1);

    act(() => FakeNotification.shown[0].onclick!());
    expect(window.focus).toHaveBeenCalled();
    expect(screen.getByText("/today")).toBeTruthy();

    await pass(24 * 3_600_000);
    expect(FakeNotification.shown).toHaveLength(2);
  });

  it("waits until 8:00", async () => {
    vi.setSystemTime(new Date(2027, 0, 5, 7, 57));
    openOrgMe();
    await turnOn();
    await pass(60_000);
    expect(FakeNotification.shown).toEqual([]);
    await pass(180_000);
    expect(FakeNotification.shown).toHaveLength(1);
  });

  it("shows the first three texts without Markdown, and the number of the others", async () => {
    due = ["**Pay** rent", "b".repeat(90), "Call Tom", "4", "5"];
    openOrgMe();
    await turnOn();
    expect(FakeNotification.shown[0].title).toBe("Heute offen: 5");
    expect(FakeNotification.shown[0].options.body).toBe(
      `Pay rent\n${"b".repeat(80)}…\nCall Tom\nund 2 weitere`,
    );
  });

  it("does not come on a day with nothing due", async () => {
    due = [];
    openOrgMe();
    await turnOn();
    await pass(120_000);
    expect(FakeNotification.shown).toEqual([]);
  });

  it("comes at a later look when the server did not answer", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    failing = true;
    openOrgMe();
    await turnOn();
    expect(FakeNotification.shown).toEqual([]);
    expect(warn).toHaveBeenCalled();
    failing = false;
    await pass(60_000);
    expect(FakeNotification.shown).toHaveLength(1);
    warn.mockRestore();
  });

  it("stays off and says why when the browser refuses", async () => {
    FakeNotification.answer = "denied";
    openOrgMe();
    await turnOn();
    expect(isOn()).toBe("false");
    expect(screen.getByText(/lässt keine Meldungen von OrgMe zu/)).toBeTruthy();
    expect(FakeNotification.shown).toEqual([]);
  });

  it("stops when the owner turns it off", async () => {
    openOrgMe();
    await turnOn();
    fireEvent.click(screen.getByRole("switch", { name: SWITCH }));
    await pass(24 * 3_600_000);
    expect(isOn()).toBe("false");
    expect(FakeNotification.shown).toHaveLength(1);
  });
});
