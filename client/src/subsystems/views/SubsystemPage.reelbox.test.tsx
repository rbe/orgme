// id: ADR-0026
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Layout } from "../../core/components/Layout.tsx";
import { chooseLanguage } from "../../core/lib/language.ts";
import { SubsystemPage } from "./SubsystemPage.tsx";
import type { SubsystemList } from "../../core/lib/api.ts";

// ADR-0026 decision 7: OrgMe builds in the UI package of rbe/reelbox. Its
// group shows in the bar, and the download page reads the allowed hosts
// only through the forwarding route of the OrgMe server.

const SETTINGS = { meName: "Ich", meId: "me", mcpServers: [] };
const HOSTS_API = "/api/subsystems/reelbox/settings/allowed-hosts";
const START_HINT =
  "Im Repository rbe/reelbox mit „make image“ das Image bauen, dann OrgMe mit „make run“ neu starten.";

function reelbox(state: "started" | "not-started"): SubsystemList {
  return {
    subsystems: [
      {
        name: "reelbox",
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

function stubApi(list: SubsystemList) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/subsystems") return answer(200, list);
    if (url === "/api/settings") return answer(200, SETTINGS);
    if (url === HOSTS_API) return answer(200, { hosts: ["instagram.com"] });
    return answer(200, { exists: false });
  });
  vi.stubGlobal("fetch", fetchMock);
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
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("reelbox UI package in OrgMe", () => {
  it("shows the group of the UI package in the bar", async () => {
    stubApi(reelbox("started"));
    renderShell("/today");
    const group = await screen.findByRole("group", { name: "Reelbox" });
    const link = screen.getByRole("link", { name: "Reelbox: Transkripte" });
    expect(group.contains(link)).toBe(true);
    expect(link.getAttribute("href")).toBe("/subsystems/reelbox/transcripts");
  });

  it("shows the allowed hosts of a started reelbox through the forwarding route", async () => {
    const fetchMock = stubApi(reelbox("started"));
    renderShell("/subsystems/reelbox");
    expect(await screen.findByText("instagram.com")).toBeTruthy();
    expect(fetchMock.mock.calls.map(([u]) => String(u))).toContain(HOSTS_API);
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).startsWith("http")),
    ).toBe(false);
  });

  it("follows the language of OrgMe and shows no switch of its own", async () => {
    stubApi(reelbox("started"));
    renderShell("/subsystems/reelbox");
    await screen.findByText("instagram.com");
    expect(
      screen.getByRole("heading", { name: "Erlaubte Hosts" }),
    ).toBeTruthy();

    act(() => chooseLanguage("en"));

    expect(
      screen.queryByRole("heading", { name: "Erlaubte Hosts" }),
    ).toBeNull();
    expect(
      screen.getByRole("link", { name: "Reelbox: Transcripts" }),
    ).toBeTruthy();
    const page = document.querySelector<HTMLElement>(".subsystem-view");
    expect(page?.textContent).toContain("instagram.com");
    expect(
      within(page as HTMLElement).queryByRole("button", { name: "Deutsch" }),
    ).toBeNull();
  });

  it("shows the status page with how to start a reelbox that does not answer", async () => {
    const fetchMock = stubApi(reelbox("not-started"));
    renderShell("/subsystems/reelbox");
    expect(await screen.findByText(START_HINT)).toBeTruthy();
    expect(fetchMock.mock.calls.map(([u]) => String(u))).not.toContain(
      HOSTS_API,
    );
  });
});
