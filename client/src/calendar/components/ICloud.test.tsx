// id: ADR-2027-01-01-rs6
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type {
  ICloudDate,
  ICloudStatus,
} from "../../../../shared/src/calendar/icloudTypes.ts";
import { monthStr } from "../../../../shared/src/journal/journalDates.ts";
import { chooseLanguage } from "../../core/lib/language.ts";
import { Calendar } from "../views/Calendar.tsx";
import { Today } from "../views/Today.tsx";
import { todayStr } from "../../../../shared/src/journal/journalDates.ts";
import { ICloudSettings } from "./ICloudSettings.tsx";

const WORK = { url: "/cal/work", name: "Arbeit", canWrite: true };
const HOLIDAYS = { url: "/cal/holidays", name: "Feiertage", canWrite: false };

const OFF: ICloudStatus = {
  connected: false,
  appleId: null,
  zone: null,
  calendars: [],
  selected: [],
  target: null,
  lastSync: null,
  lastCounts: { toOrgMe: 0, toICloud: 0 },
  conflicts: [],
  problems: [],
};

const ON: ICloudStatus = {
  ...OFF,
  connected: true,
  appleId: "kim@example.org",
  zone: "Europe/Berlin",
  calendars: [WORK, HOLIDAYS],
};

const EVENT = {
  title: "Zahnarzt",
  notes: "Karte mitnehmen",
  date: "2027-03-04",
  time: "09:00",
  length: "30m",
};

interface Call {
  method: string;
  url: string;
  body: unknown;
}

/** A server with the given status. `answers` replaces the answer of a call. */
function stubServer(
  status: ICloudStatus,
  dates: ICloudDate[] = [],
  answers: Record<string, () => Response> = {},
) {
  const calls: Call[] = [];
  let stored = status;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });
      const answer = answers[`${method} ${url}`];
      if (answer) return answer();
      if (url.startsWith("/api/calendar/icloud/dates"))
        return Response.json(dates);
      if (url === "/api/calendar/icloud/login")
        stored = method === "PUT" ? ON : OFF;
      if (url === "/api/calendar/icloud/calendars")
        stored = { ...stored, ...body };
      if (url.startsWith("/api/calendar/icloud")) return Response.json(stored);
      if (url.startsWith("/api/settings")) return Response.json({});
      return Response.json([]);
    }),
  );
  return calls;
}

const syncs = (calls: Call[]) =>
  calls.filter((c) => c.url === "/api/calendar/icloud/sync");

function show(view: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}>{view}</QueryClientProvider>);
  return qc;
}

const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => chooseLanguage("de"));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("no sync without a click", () => {
  it.each([
    ["Kalender", <Calendar />, "Abgleichen"],
    ["Heute", <Today />, undefined],
    ["Einstellungen", <ICloudSettings />, "Trennen"],
  ])("calls no route that reaches iCloud: %s", async (_page, view, button) => {
    const calls = stubServer(ON);
    show(view);
    if (button) await screen.findByRole("button", { name: button });
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
    expect(syncs(calls)).toEqual([]);
  });

  it("shows no button on Kalender without a connection", async () => {
    const calls = stubServer(OFF);
    show(<Calendar />);
    await waitFor(() =>
      expect(calls.some((c) => c.url === "/api/calendar/icloud")).toBe(true),
    );
    expect(screen.queryByRole("button", { name: "Abgleichen" })).toBeNull();
  });
});

describe("the connection", () => {
  it("connects with the zone of the browser and drops the password", async () => {
    const calls = stubServer(OFF);
    const qc = show(<ICloudSettings />);
    const password = await screen.findByLabelText("App-spezifisches Passwort");
    expect(password.getAttribute("type")).toBe("password");
    expect(password.getAttribute("autocomplete")).toBe("off");
    fireEvent.change(screen.getByLabelText("Apple-ID"), {
      target: { value: "kim@example.org" },
    });
    fireEvent.change(password, { target: { value: "abcd-efgh" } });
    press("Verbinden");
    await screen.findByText("Verbunden als kim@example.org");
    expect(screen.getByText(/icloud\.com/)).toBeTruthy();
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
      appleId: "kim@example.org",
      password: "abcd-efgh",
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    expect(screen.queryByDisplayValue("abcd-efgh")).toBeNull();
    const kept = qc.getMutationCache().getAll();
    expect(JSON.stringify(kept.map((m) => m.state.variables))).not.toContain(
      "abcd-efgh",
    );
  });

  it("shows why the connection failed", async () => {
    stubServer(OFF, [], {
      "PUT /api/calendar/icloud/login": () =>
        Response.json(
          { error: "iCloud lehnt das Passwort ab" },
          { status: 502 },
        ),
    });
    show(<ICloudSettings />);
    fireEvent.change(await screen.findByLabelText("Apple-ID"), {
      target: { value: "kim@example.org" },
    });
    fireEvent.change(screen.getByLabelText("App-spezifisches Passwort"), {
      target: { value: "falsch" },
    });
    press("Verbinden");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "iCloud lehnt das Passwort ab",
    );
  });

  it("saves each choice of the calendars and disconnects", async () => {
    const calls = stubServer(ON);
    show(<ICloudSettings />);
    const target = await screen.findByLabelText(
      "Kalender für neue Termine aus OrgMe",
    );
    const offered = () =>
      within(target)
        .getAllByRole("option")
        .map((o) => o.textContent);
    expect(offered()).toEqual(["Keiner: OrgMe sendet keine neuen Termine"]);
    expect(screen.getByText("(wird nur angezeigt)")).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox", { name: /Feiertage/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Arbeit" }));
    await waitFor(() => expect(offered()).toContain("Arbeit"));
    expect(offered()).not.toContain("Feiertage");
    fireEvent.change(target, { target: { value: WORK.url } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Arbeit" }));

    const puts = () => calls.filter((c) => c.method === "PUT");
    await waitFor(() => expect(puts()).toHaveLength(4));
    expect(puts().map((c) => c.body)).toEqual([
      { selected: [HOLIDAYS.url], target: null },
      { selected: [HOLIDAYS.url, WORK.url], target: null },
      { selected: [HOLIDAYS.url, WORK.url], target: WORK.url },
      { selected: [HOLIDAYS.url], target: null },
    ]);

    press("Trennen");
    await screen.findByLabelText("Apple-ID");
    expect(calls.some((c) => c.method === "DELETE")).toBe(true);
  });
});

describe("a sync", () => {
  const CONFLICTS: ICloudStatus = {
    ...ON,
    problems: [{ code: "refused", name: "Elternabend" }],
    conflicts: [
      {
        entryId: "e1",
        version: "v1",
        orgme: { kind: "event", event: EVENT },
        icloud: null,
      },
    ],
  };

  it("shows the problems and both versions", async () => {
    stubServer(CONFLICTS);
    show(<Calendar />);
    await screen.findByText("iCloud erlaubt die Änderung nicht: Elternabend");
    expect(screen.getByText("bei iCloud gelöscht")).toBeTruthy();
    expect(screen.getByText("Länge in Minuten: 30")).toBeTruthy();
    expect(screen.getByText("Notizen: Karte mitnehmen")).toBeTruthy();
  });

  it.each([
    ["OrgMe-Fassung behalten", "orgme"],
    ["iCloud-Fassung behalten", "icloud"],
  ])("sends the version with „%s“", async (button, keep) => {
    const calls = stubServer(CONFLICTS);
    show(<Calendar />);
    await screen.findByRole("button", { name: button });
    const id = screen
      .getByRole("button", { name: button })
      .getAttribute("aria-describedby")!;
    expect(document.getElementById(id)?.textContent).toBe("Zahnarzt");
    press(button);
    await waitFor(() => expect(syncs(calls)).toHaveLength(1));
    expect(syncs(calls)[0].body).toEqual({
      choices: [{ entryId: "e1", version: "v1", keep }],
    });
  });

  it("says that it runs, and then why it failed", async () => {
    let fail: () => void = () => {};
    const calls = stubServer(ON, [], {
      "POST /api/calendar/icloud/sync": () =>
        new Promise<Response>((resolve) => {
          fail = () =>
            resolve(
              Response.json(
                { error: "iCloud antwortet nicht" },
                { status: 502 },
              ),
            );
        }) as unknown as Response,
    });
    show(<Calendar />);
    await screen.findByRole("button", { name: "Abgleichen" });
    press("Abgleichen");
    const running = await screen.findByRole("button", {
      name: "Abgleich läuft",
    });
    expect(running.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(running);
    expect(syncs(calls)).toHaveLength(1);
    fail();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "iCloud antwortet nicht",
    );
    expect(syncs(calls)[0].body).toEqual({});
  });
});

describe("after a sync", () => {
  const conflict = (entryId: string, title: string) => ({
    entryId,
    version: "v1",
    orgme: { kind: "event" as const, event: { ...EVENT, title } },
    icloud: null,
  });
  const TWO = [conflict("e1", "Zahnarzt"), conflict("e2", "Elternabend")];

  /** Each sync resolves the first open conflict. */
  async function showTwo() {
    let open = TWO;
    stubServer({ ...ON, conflicts: TWO }, [], {
      "POST /api/calendar/icloud/sync": () => {
        open = open.slice(1);
        return Response.json({ ...ON, conflicts: open });
      },
      "GET /api/calendar/icloud": () =>
        Response.json({ ...ON, conflicts: open }),
    });
    show(<Calendar />);
    await screen.findByRole("heading", { name: "Zahnarzt" });
  }

  const keepFirst = () =>
    fireEvent.click(
      screen.getAllByRole("button", { name: "OrgMe-Fassung behalten" })[0],
    );

  it("focuses the next conflict, then „Abgleichen“, and says the result", async () => {
    await showTwo();
    keepFirst();
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Elternabend"),
    );
    expect(screen.getByText(/^Abgleich beendet. Konflikte: 1\./)).toBeTruthy();
    keepFirst();
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Abgleichen"),
    );
    const result = screen.getByText(/^Abgleich beendet. Konflikte: 0\./);
    expect(result.closest("[role=status]")).toBeTruthy();
  });
});

describe("before the dates arrived", () => {
  it.each([
    ["Heute", <Today />, /Nichts für heute/],
    ["Kalender", <Calendar />, "Nichts hier."],
  ])("does not say that nothing is there: %s", async (_page, view, text) => {
    const calls = stubServer(OFF);
    const answer = fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes("/dates?")
        ? new Promise<Response>(() => {})
        : answer(input, init),
    );
    show(view);
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText(text)).toBeNull();
  });
});

function date(over: Partial<ICloudDate>): ICloudDate {
  return {
    title: "Messe",
    date: todayStr(),
    time: "00:00",
    length: "1d",
    lastDay: todayStr(),
    location: "Halle 3",
    calendar: "Arbeit",
    reason: "series",
    ...over,
  };
}

describe("the dates that OrgMe only shows", () => {
  it("marks each day of a date over three days", async () => {
    const month = monthStr();
    stubServer(OFF, [
      date({ date: `${month}-10`, lastDay: `${month}-12`, length: "3d" }),
    ]);
    show(<Calendar />);
    const marked = () =>
      screen
        .getAllByRole("button", { name: /Termin/ })
        .map((b) => b.textContent);
    await waitFor(() => expect(marked()).toEqual(["10", "11", "12"]));
    fireEvent.click(screen.getByRole("button", { name: /, 11\. / }));
    expect(screen.getByText("Messe")).toBeTruthy();
    expect(screen.getByText(/^ganztägig, bis 12\./)).toBeTruthy();
    expect(screen.getByText(/Arbeit · Serie/)).toBeTruthy();
  });

  it("shows a date of today on Heute and does not say that nothing is there", async () => {
    stubServer(OFF, [
      date({ time: "14:00", length: "90m", reason: "invitation" }),
    ]);
    show(<Today />);
    expect(await screen.findByText("14:00–15:30")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Termine (1)" })).toBeTruthy();
    expect(screen.getByText("Halle 3")).toBeTruthy();
    expect(screen.queryByText(/Nichts für heute/)).toBeNull();
    expect(screen.queryByText("Heute nichts fällig.")).toBeNull();
  });

  it("keeps Heute usable when the dates do not load", async () => {
    stubServer(OFF, [], {
      [`GET /api/calendar/icloud/dates?from=${todayStr()}&to=${todayStr()}`]:
        () => Response.json({ error: "kaputt" }, { status: 500 }),
    });
    show(<Today />);
    expect(
      await screen.findByText(
        "Die Termine von iCloud konnten nicht gelesen werden.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Nichts für heute/)).toBeNull();
  });
});
