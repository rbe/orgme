// id: ADR-0026
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Layout } from "../../core/components/Layout.tsx";
import { SubsystemPage } from "./SubsystemPage.tsx";
import type { SubsystemList } from "../../core/lib/api.ts";

// ADR-0026 decision 7: OrgMe builds in the UI package of rbe/finance. Its group
// shows in the bar, and its pages call the API only through the forwarding
// route of the OrgMe server.

const SETTINGS = { meName: "Ich", meId: "me", mcpServers: [] };
const API = "/api/subsystems/finance/api";
const START_HINT = "Im Repository rbe/finance mit „make run“ starten.";
const CATEGORIES = [
  {
    id: "food",
    label: "Lebensmittel",
    icon: "Package",
    budgetCents: 0,
    color: "#22c55e",
  },
];

function finance(state: "started" | "not-started"): SubsystemList {
  return {
    subsystems: [
      {
        name: "finance",
        state,
        version: state === "started" ? "0.1.1" : null,
        detail: null,
        startHint: START_HINT,
        exports: false,
        imports: false,
        tools: true,
      },
    ],
  };
}

function answerOf(url: string, list: SubsystemList): unknown {
  if (url === "/api/subsystems") return list;
  if (url === "/api/settings") return SETTINGS;
  if (url === `${API}/kv/fdv2_cats`)
    return { value: JSON.stringify(CATEGORIES) };
  if (url.startsWith(`${API}/kv/`)) return null;
  return { totalBudgetCents: 0, budgetStatus: [] };
}

function stubApi(list: SubsystemList) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
    Response.json(answerOf(String(input), list)),
  );
  vi.stubGlobal("fetch", fetchMock);
  return () => fetchMock.mock.calls.map(([url]) => String(url));
}

function renderShell(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // The pages of finance read their subject from the address of the browser.
  window.history.replaceState(null, "", path);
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
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("finance UI package in OrgMe", () => {
  it("shows the group of the UI package in the bar", async () => {
    stubApi(finance("started"));
    renderShell("/today");
    const group = await screen.findByRole("group", { name: "Finanzen" });
    const link = screen.getByRole("link", { name: "Finanzen: Haushaltsbuch" });
    expect(group.contains(link)).toBe(true);
    expect(link.getAttribute("href")).toBe("/subsystems/finance/buch");
  });

  it("shows a page of a started finance through the forwarding route", async () => {
    const urls = stubApi(finance("started"));
    renderShell("/subsystems/finance/settings");
    expect(await screen.findByText("Lebensmittel")).toBeTruthy();
    expect(urls()).toContain(`${API}/kv/fdv2_cats`);
    expect(urls().filter((url) => /\/(kv|tx|stats)\b/.test(url))).toEqual(
      urls().filter((url) => url.startsWith(`${API}/`)),
    );
  });

  it("shows the status page with how to start a finance that does not answer", async () => {
    const urls = stubApi(finance("not-started"));
    renderShell("/subsystems/finance");
    expect(await screen.findByText(START_HINT)).toBeTruthy();
    expect(urls().some((url) => url.startsWith(`${API}/`))).toBe(false);
  });
});
