// id: ADR-2027-01-01-z9a
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter, useLocation } from "react-router-dom";
import { ReminderSettings } from "../../settings/components/ReminderSettings.tsx";
import { createAppQueryClient } from "../../core/lib/queryClient.ts";
import { getWriteErrorState } from "../../core/lib/writeErrors.ts";
import type { Entry } from "../../core/lib/api.ts";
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
    readonly options: { body: string; tag?: string },
  ) {
    FakeNotification.shown.push(this);
  }
}

/** The answers of the server to the three reads, by their query value. */
let answers: Record<
  "dueUntil" | "deadline" | "followUpUntil",
  Partial<Entry>[]
>;
let failing: boolean;

const tasks = (...texts: string[]): Partial<Entry>[] =>
  texts.map((content) => ({
    id: content,
    content,
    type: "task",
    status: "open",
  }));

const answer = vi.fn(async (input: RequestInfo | URL) => {
  if (failing) throw new Error("offline");
  const query = new URL(String(input), "http://orgme").searchParams;
  for (const [name, entries] of Object.entries(answers))
    if (query.has(name)) return Response.json(entries);
  return Response.json({});
});

const entryReads = () =>
  answer.mock.calls.filter(([url]) => String(url).startsWith("/api/entries"));

function Page() {
  useDailyReminder();
  return (
    <>
      <p>{useLocation().pathname}</p>
      <Link to="/todos">Aufgaben</Link>
      <ReminderSettings />
    </>
  );
}

function openOrgMe() {
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <MemoryRouter initialEntries={["/notes"]}>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** OrgMe in a browser where the owner turned the message on before. */
function openWithMessage() {
  FakeNotification.permission = "granted";
  localStorage.setItem("orgme.reminders", "on");
  openOrgMe();
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const MINUTE = 60_000;
/** The look after the one that gives the server its moment. */
const secondLook = () => pass(MINUTE + 5_000);

async function clickSwitch() {
  fireEvent.click(screen.getByRole("switch", { name: SWITCH }));
  await pass(10);
}

const isOn = () =>
  screen.getByRole("switch", { name: SWITCH }).getAttribute("aria-checked");

const bodies = () => FakeNotification.shown.map((m) => m.options.body);

function stubWarn() {
  return vi.spyOn(console, "warn").mockImplementation(() => {});
}

function blockStorage() {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
}

beforeEach(() => {
  answers = { deadline: tasks("Pay rent"), dueUntil: [], followUpUntil: [] };
  failing = false;
  answer.mockClear();
  FakeNotification.permission = "default";
  FakeNotification.answer = "granted";
  FakeNotification.shown = [];
  vi.useFakeTimers({ now: new Date(2027, 0, 5, 9, 0) });
  vi.stubGlobal("Notification", FakeNotification);
  vi.stubGlobal("fetch", answer);
  vi.stubGlobal("focus", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the message of the day", () => {
  it("is off and reads nothing until the owner turns it on", async () => {
    openOrgMe();
    await pass(3 * MINUTE);
    expect(isOn()).toBe("false");
    expect(entryReads()).toEqual([]);
    expect(FakeNotification.shown).toEqual([]);
  });

  it("comes once a day, and a click opens Heute", async () => {
    openWithMessage();
    await secondLook();
    expect(FakeNotification.shown.map((m) => m.title)).toEqual([
      "Heute offen: 1",
    ]);
    await pass(5 * MINUTE);
    expect(FakeNotification.shown).toHaveLength(1);
    expect(entryReads()).toHaveLength(3);

    act(() => FakeNotification.shown[0].onclick!());
    expect(window.focus).toHaveBeenCalled();
    expect(screen.getByText("/today")).toBeTruthy();

    await pass(24 * 60 * MINUTE);
    expect(FakeNotification.shown.map((m) => m.options.tag)).toEqual([
      "orgme-day-2027-01-05",
      "orgme-day-2027-01-06",
    ]);
  });

  it("holds the repeating task that the server adds just after the first look", async () => {
    answers.deadline = [];
    openWithMessage();
    await pass(30_000);
    answers.deadline = tasks("Pay rent");
    await pass(MINUTE);
    expect(bodies()).toEqual(["Pay rent"]);
  });

  it("waits until 8:00", async () => {
    vi.setSystemTime(new Date(2027, 0, 5, 7, 57));
    openWithMessage();
    await pass(2 * MINUTE);
    expect(entryReads()).toEqual([]);
    await pass(4 * MINUTE);
    expect(FakeNotification.shown).toHaveLength(1);
  });

  it("names what is due today before the follow-ups and the overdue tasks, each text once", async () => {
    answers = {
      dueUntil: [
        ...tasks("Water the plants"),
        { ...tasks("Water the plants")[0], id: "older" },
        ...tasks("Old bill"),
      ],
      deadline: tasks("**Pay** rent", "b".repeat(90)),
      followUpUntil: tasks("Call Tom"),
    };
    openWithMessage();
    await secondLook();
    expect(FakeNotification.shown[0].title).toBe("Heute offen: 6");
    expect(bodies()).toEqual([
      `Pay rent\n${"b".repeat(80)}…\nCall Tom\nund 2 weitere`,
    ]);
  });

  it("holds the follow-up of a note only on its day", async () => {
    const note = { type: "note" } as const;
    answers.deadline = [];
    answers.followUpUntil = [
      { id: "1", content: "Old idea", follow_up: "2027-01-04", ...note },
      { id: "2", content: "New idea", follow_up: "2027-01-05", ...note },
    ];
    openWithMessage();
    await secondLook();
    expect(bodies()).toEqual(["New idea"]);
  });

  it("does not come on a day with nothing due", async () => {
    answers.deadline = [];
    openWithMessage();
    await secondLook();
    answers.deadline = tasks("Added later");
    await pass(3 * MINUTE);
    expect(FakeNotification.shown).toEqual([]);
  });

  it("warns once for a row of failures, raises no alert, and comes at a later look", async () => {
    const warn = stubWarn();
    failing = true;
    openWithMessage();
    await secondLook();
    fireEvent.click(screen.getByRole("link", { name: "Aufgaben" }));
    await pass(3 * MINUTE);
    expect(warn.mock.calls).toEqual([
      ["[reminder] the look at what is due failed:", "Error"],
    ]);
    expect(getWriteErrorState().entries).toEqual([]);
    failing = false;
    await pass(MINUTE);
    expect(FakeNotification.shown).toHaveLength(1);
  });

  it("warns once and reads nothing when the browser stops keeping the day", async () => {
    const warn = stubWarn();
    openWithMessage();
    blockStorage();
    await pass(3 * MINUTE);
    expect(warn.mock.calls.map(([, name]) => name)).toEqual(["StorageError"]);
    expect(entryReads()).toEqual([]);
    expect(FakeNotification.shown).toEqual([]);
  });
});

describe("the switch of the message", () => {
  it("shows a first message at once, and stops them when it is off", async () => {
    openOrgMe();
    await clickSwitch();
    expect(isOn()).toBe("true");
    expect(bodies()).toEqual(["Die tägliche Meldung ist eingeschaltet."]);
    expect(screen.getByText(/hat eine erste Meldung gezeigt/)).toBeTruthy();
    await clickSwitch();
    await pass(24 * 60 * MINUTE);
    expect(isOn()).toBe("false");
    expect(FakeNotification.shown).toHaveLength(1);
  });

  it("stays off and says why when the browser refuses", async () => {
    FakeNotification.answer = "denied";
    openOrgMe();
    await clickSwitch();
    expect(isOn()).toBe("false");
    expect(screen.getByText(/lässt keine Meldungen von OrgMe zu/)).toBeTruthy();
    expect(FakeNotification.shown).toEqual([]);
  });

  it("stays off and says that the browser keeps nothing", async () => {
    blockStorage();
    openOrgMe();
    await clickSwitch();
    expect(isOn()).toBe("false");
    expect(screen.getByText(/speichert nichts für OrgMe/)).toBeTruthy();
  });

  it.each([
    ["has no messages", () => Reflect.deleteProperty(window, "Notification")],
    [
      "lets no page show one",
      () =>
        vi.stubGlobal(
          "Notification",
          class {
            static permission = "granted";
            static requestPermission = async () => "granted";
            constructor() {
              throw new TypeError("Illegal constructor");
            }
          },
        ),
    ],
  ])("stays off when the browser %s", async (_case, prepare) => {
    prepare();
    openOrgMe();
    await clickSwitch();
    expect(isOn()).toBe("false");
    expect(screen.getByText(/kann keine Meldungen zeigen/)).toBeTruthy();
  });
});
