// id: ADR-0026
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Layout } from "../../core/components/Layout.tsx";
import { SubsystemPage } from "./SubsystemPage.tsx";
import type { SubsystemList } from "../../core/lib/api.ts";
import { NO_AI_SET_UP } from "../../ai/testing/aiStates.ts";

// ADR-0026 decision 7: OrgMe builds in the UI package of rbe/foodie. Its
// group shows in the bar, and the diary page calls the diary API only
// through the forwarding route of the OrgMe server.

const SETTINGS = { meName: "Ich", meId: "me" };
const DIARY_API = "/api/subsystems/foodie/api/tagebuch";
const PLANNER_API = "/api/subsystems/foodie/api/planer";
// The pages of the planner read the query from the address of the window.
const SUGGEST = "/subsystems/foodie/vorschlaege";
const DAY = "?date=2026-09-14&flatId=flat-1";
const NO_AI = "Für den Essensplaner ist noch keine KI eingerichtet.";
const START_HINT = "Im Repository rbe/foodie mit „make run“ starten.";

function foodie(state: "started" | "not-started"): SubsystemList {
  return {
    subsystems: [
      {
        name: "foodie",
        state,
        version: state === "started" ? "1.1.0" : null,
        detail: null,
        startHint: START_HINT,
        exports: false,
        imports: false,
        tools: false,
      },
    ],
  };
}

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** One person in one flat, and a day without meals. */
const PLANNED: Record<string, unknown> = {
  [`${PLANNER_API}/persons`]: [{ id: "p1", name: "Mia", color: "#aabbcc" }],
  [`${PLANNER_API}/flats`]: [
    { id: "flat-1", name: "Stadt", type: "home", isPrimary: true },
  ],
};

function stubApi(list: SubsystemList, more: Record<string, unknown> = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url in more) return answer(200, more[url]);
    if (url === "/api/subsystems") return answer(200, list);
    if (url === "/api/settings") return answer(200, SETTINGS);
    if (url === "/api/ai/status" || url === `${PLANNER_API}/ai`)
      return answer(200, NO_AI_SET_UP);
    if (url === "/api/entities?type=person")
      return answer(200, [{ id: "p1", type: "person", name: "Mia" }]);
    if (url === DIARY_API) {
      return answer(200, {
        path: "/data/tagebuch.json",
        revision: "r1",
        data: { eintraege: [], tage: {} },
      });
    }
    if (url === `${PLANNER_API}/onboarding`)
      return answer(200, { status: "completed" });
    if (url.startsWith(`${PLANNER_API}/day`))
      return answer(200, {
        flatId: "flat-1",
        flatName: "Stadt",
        presentPersonIds: [],
      });
    if (url.startsWith(`${PLANNER_API}/shopping`))
      return answer(200, { items: [] });
    if (url.startsWith(`${PLANNER_API}/week`))
      return answer(200, { weekStart: "", weekEnd: "", cells: [], trips: [] });
    if (url === `${DIARY_API}/mahlzeiten`) return answer(201, { id: "m1" });
    if (url.startsWith(PLANNER_API)) return answer(200, []);
    return answer(200, { exists: false });
  });
  vi.stubGlobal("fetch", fetchMock);
  // The meal form of the diary scrolls to the top when it opens; jsdom has no scrolling.
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  return fetchMock;
}

function renderShell(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route path="subsystems/:name/*" element={<SubsystemPage />} />
            <Route path="today" element={<p>Heute</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.pushState({}, "", "/");
});

describe("foodie UI package in OrgMe", () => {
  it("shows the group of the UI package in the bar", async () => {
    stubApi(foodie("started"));
    renderShell("/today");
    const group = await screen.findByRole("group", { name: "Foodie" });
    const link = screen.getByRole("link", { name: "Foodie: Tagebuch" });
    expect(group.contains(link)).toBe(true);
    expect(link.getAttribute("href")).toBe("/subsystems/foodie/");
  });

  it("shows the diary of a started foodie through the forwarding route", async () => {
    const fetchMock = stubApi(foodie("started"));
    renderShell("/subsystems/foodie");
    expect(await screen.findByRole("tab", { name: "Verlauf" })).toBeTruthy();
    await vi.waitFor(() =>
      expect(fetchMock.mock.calls.map(([u]) => String(u))).toContain(DIARY_API),
    );
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).startsWith("http")),
    ).toBe(false);
  });

  it("shows the status page with how to start a foodie that does not answer", async () => {
    const fetchMock = stubApi(foodie("not-started"));
    renderShell("/subsystems/foodie");
    expect(await screen.findByText(START_HINT)).toBeTruthy();
    expect(fetchMock.mock.calls.map(([u]) => String(u))).not.toContain(
      DIARY_API,
    );
  });

  it("names the light theme, so a dark system does not change the page", async () => {
    stubApi(foodie("started"));
    renderShell("/today");
    await screen.findByRole("group", { name: "Foodie" });
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("mounts the week page of the food planner", async () => {
    const fetchMock = stubApi(foodie("started"));
    renderShell("/subsystems/foodie/woche");
    expect(
      await screen.findByRole("heading", { name: "Wochenplan" }),
    ).toBeTruthy();
    expect(
      await screen.findByText("Noch keine Personen angelegt."),
    ).toBeTruthy();
    expect(fetchMock.mock.calls.map(([u]) => String(u))).toContain(
      `${PLANNER_API}/persons`,
    );
  });

  it("mounts the fridge page of the food planner from its item in the bar", async () => {
    const fetchMock = stubApi(foodie("started"));
    renderShell("/subsystems/foodie/kuehlschrank");
    expect(
      await screen.findByRole("heading", { name: "Kühlschrank" }),
    ).toBeTruthy();
    expect(
      await screen.findByText("Noch keine Wohnung angelegt."),
    ).toBeTruthy();
    const item = screen.getByRole("link", { name: "Foodie: Kühlschrank" });
    expect(item.getAttribute("aria-current")).toBe("page");
    expect(fetchMock.mock.calls.map(([u]) => String(u))).toContain(
      `${PLANNER_API}/flats`,
    );
  });

  it("opens a day of the food planner from its item in the bar", async () => {
    const fetchMock = stubApi(foodie("started"), PLANNED);
    renderShell("/today");
    fireEvent.click(
      await screen.findByRole("link", { name: "Foodie: Tag planen" }),
    );
    expect(
      await screen.findByRole("heading", { name: /^Stadt · / }),
    ).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Mia" })).toBeTruthy();
    const item = screen.getByRole("link", { name: "Foodie: Tag planen" });
    expect(item.getAttribute("aria-current")).toBe("page");
    expect(
      fetchMock.mock.calls.some(([u]) =>
        String(u).startsWith(`${PLANNER_API}/day?`),
      ),
    ).toBe(true);
  });

  it("stores a meal of the diary through the forwarding route without a button", async () => {
    const fetchMock = stubApi(foodie("started"));
    renderShell("/subsystems/foodie");
    const food = await screen.findByLabelText("Was genau?");
    fireEvent.change(food, { target: { value: "Suppe" } });
    fireEvent.blur(food);
    await vi.waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `${DIARY_API}/mahlzeiten`,
        expect.objectContaining({ method: "POST" }),
      ),
    );
    expect(
      screen.queryByRole("button", { name: "Mahlzeit speichern" }),
    ).toBeNull();
  });

  it("marks only the item of the open page as active", async () => {
    stubApi(foodie("started"));
    renderShell("/subsystems/foodie/woche");
    const week = await screen.findByRole("link", {
      name: "Foodie: Wochenplan",
    });
    const diary = screen.getByRole("link", { name: "Foodie: Tagebuch" });
    expect(week.getAttribute("aria-current")).toBe("page");
    expect(diary.getAttribute("aria-current")).toBeNull();
  });

  // id: ADR-0025
  it("gives the setup the persons of OrgMe, and reads them only there", async () => {
    const fetchMock = stubApi(foodie("started"));
    const readPersons = () =>
      fetchMock.mock.calls.some(([u]) => String(u).startsWith("/api/entities"));
    renderShell("/subsystems/foodie/woche");
    await screen.findByText("Noch keine Personen angelegt.");
    expect(readPersons()).toBe(false);
    cleanup();
    renderShell("/subsystems/foodie/einrichtung");
    expect(
      await screen.findByRole("heading", { name: "Vorschläge aus OrgMe" }),
    ).toBeTruthy();
    expect(await screen.findByText(/Mia/)).toBeTruthy();
    expect(readPersons()).toBe(true);
  });

  // id: ADR-0025
  it("lets the suggestion page ask its own server for the AI, and not OrgMe", async () => {
    const fetchMock = stubApi(foodie("started"));
    window.history.pushState({}, "", SUGGEST + DAY);
    renderShell(SUGGEST + DAY);
    expect(await screen.findByText(NO_AI)).toBeTruthy();
    const asked = fetchMock.mock.calls.map(([u]) => String(u));
    expect(asked).toContain(`${PLANNER_API}/ai`);
    expect(asked).not.toContain("/api/ai/complete");
  });
});
