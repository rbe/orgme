// id: ADR-0026
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Layout } from "../../core/components/Layout.tsx";
import { SubsystemPage } from "./SubsystemPage.tsx";
import type { SubsystemList } from "../../core/lib/api.ts";

// ADR-0026 decision 7: OrgMe builds in the UI package of rbe/erechnung. Its
// group shows in the bar, and the files page calls the file API only
// through the forwarding route of the OrgMe server.

const SETTINGS = { meName: "Ich", meId: "me", mcpServers: [] };
const FILES_API = "/api/subsystems/erechnung/files";
const START_HINT = "Im Repository rbe/erechnung mit „make run“ starten.";

function erechnung(state: "started" | "not-started"): SubsystemList {
  return {
    subsystems: [
      {
        name: "erechnung",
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
    if (url === FILES_API) {
      return answer(200, {
        files: [
          {
            name: "rechnungen/2026-001.pdf",
            size: 2048,
            modified: "2026-12-06T12:00:00Z",
          },
        ],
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
  vi.restoreAllMocks();
});

describe("erechnung UI package in OrgMe", () => {
  it("shows the group of the UI package in the bar", async () => {
    stubApi(erechnung("started"));
    renderShell("/today");
    const group = await screen.findByRole("group", { name: "E-Rechnung" });
    const link = screen.getByRole("link", { name: "E-Rechnung: Dateien" });
    expect(group.contains(link)).toBe(true);
    expect(link.getAttribute("href")).toBe("/subsystems/erechnung/");
  });

  it("lists the files of a started erechnung through the forwarding route", async () => {
    const fetchMock = stubApi(erechnung("started"));
    renderShell("/subsystems/erechnung");
    expect(await screen.findByText("rechnungen/2026-001.pdf")).toBeTruthy();
    expect(fetchMock.mock.calls.map(([u]) => String(u))).toContain(FILES_API);
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).startsWith("http")),
    ).toBe(false);
  });

  it("shows the status page with how to start an erechnung that does not answer", async () => {
    const fetchMock = stubApi(erechnung("not-started"));
    renderShell("/subsystems/erechnung");
    expect(await screen.findByText(START_HINT)).toBeTruthy();
    expect(fetchMock.mock.calls.map(([u]) => String(u))).not.toContain(
      FILES_API,
    );
  });
});
