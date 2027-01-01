// id: ADR-0026
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Layout } from "../../core/components/Layout.tsx";
import { SubsystemPage } from "./SubsystemPage.tsx";
import type { SubsystemList } from "../../core/lib/api.ts";

// The pilot of ADR-0026 decision 7: OrgMe builds in the UI package of
// rbe/dashboard. Its group shows in the bar, and its board page calls the
// dashboard API only through the forwarding route of the OrgMe server.

const SETTINGS = { meName: "Ich", meId: "me", mcpServers: [] };
const BOARD_API = "/api/subsystems/dashboard/api/dashboard";

function dashboard(state: "started" | "not-started"): SubsystemList {
  return {
    subsystems: [
      {
        name: "dashboard",
        state,
        version: state === "started" ? "1.1.0" : null,
        detail: null,
        startHint: "Im Repository rbe/dashboard mit „make run“ starten.",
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
    if (url === BOARD_API) {
      return answer(200, {
        path: "/data/dashboard.md",
        revision: "0a",
        markdown:
          "# Arbeit\n\n## Wiki\nid: wiki\n\n- [Wiki](https://wiki.example) role=docs\n",
      });
    }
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
  vi.unstubAllGlobals();
});

describe("dashboard UI package in OrgMe", () => {
  it("shows the group of the UI package in the bar", async () => {
    stubApi(dashboard("started"));
    renderShell("/today");
    const group = await screen.findByRole("group", { name: "Dashboard" });
    const link = screen.getByRole("link", { name: "Dashboard: Board" });
    expect(group.contains(link)).toBe(true);
    expect(link.getAttribute("href")).toBe("/subsystems/dashboard/");
  });

  it("shows the board of a started dashboard through the forwarding route", async () => {
    const fetchMock = stubApi(dashboard("started"));
    renderShell("/subsystems/dashboard");
    expect((await screen.findAllByText("Wiki")).length).toBeGreaterThan(0);
    expect(fetchMock.mock.calls.map(([u]) => String(u))).toContain(BOARD_API);
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).startsWith("http")),
    ).toBe(false);
  });

  it("shows the status page with how to start a dashboard that does not answer", async () => {
    const fetchMock = stubApi(dashboard("not-started"));
    renderShell("/subsystems/dashboard");
    expect(
      await screen.findByText(
        "Im Repository rbe/dashboard mit „make run“ starten.",
      ),
    ).toBeTruthy();
    expect(fetchMock.mock.calls.map(([u]) => String(u))).not.toContain(
      BOARD_API,
    );
  });
});
