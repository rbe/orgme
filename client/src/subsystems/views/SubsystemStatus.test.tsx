// id: ADR-0025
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
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Layout } from "../../core/components/Layout.tsx";
import { SubsystemStatus } from "./SubsystemStatus.tsx";
import type { SubsystemList } from "../../core/lib/api.ts";

// The shell of ADR-0025: the sidebar gets one group for each listed
// subsystem (ADR-0026 decision 6), and a subsystem that does not answer shows
// as not started with how to start it (decision 9).

const SETTINGS = { meName: "Ich", meId: "me", mcpServers: [] };

const NOT_STARTED: SubsystemList = {
  subsystems: [
    {
      name: "dashboard",
      state: "not-started",
      version: null,
      detail: null,
      startHint: "Im Repository rbe/dashboard mit „make run“ starten.",
      exports: false,
      imports: false,
      tools: false,
    },
  ],
};

function answer(status: number, body: unknown): Response {
  return {
    ok: status < 400,
    status,
    statusText: "",
    headers: { get: () => "application/json" },
    json: async () => body,
  } as unknown as Response;
}

function stubApi(subsystems: () => Response) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/subsystems") return subsystems();
    if (url === "/api/settings") return answer(200, SETTINGS);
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
            <Route path="subsystems/:name" element={<SubsystemStatus />} />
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
  localStorage.clear();
});

describe("OrgMe as shell", () => {
  it("shows the bar without group headings when no subsystem is listed", async () => {
    stubApi(() => answer(200, { subsystems: [] }));
    renderShell("/today");
    expect(await screen.findByRole("link", { name: "Heute" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "OrgMe" })).toBeNull();
    expect(screen.queryByRole("group", { name: "OrgMe" })).toBeNull();
  });

  it("shows the OrgMe group and one group for a listed subsystem without a UI package", async () => {
    stubApi(() =>
      answer(200, {
        subsystems: [{ ...NOT_STARTED.subsystems[0], name: "odisee26" }],
      }),
    );
    renderShell("/today");
    const group = await screen.findByRole("group", { name: "odisee26" });
    expect(group.textContent).toContain("Nicht gestartet");
    expect(screen.getByRole("group", { name: "OrgMe" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "odisee26: Nicht gestartet" }),
    ).toBeTruthy();
  });

  it("names how to start a subsystem that does not answer", async () => {
    stubApi(() => answer(200, NOT_STARTED));
    renderShell("/subsystems/dashboard");
    expect(
      await screen.findByText(
        "Im Repository rbe/dashboard mit „make run“ starten.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "dashboard",
    );
  });

  it("does not keep an old state when a later check fails", async () => {
    let calls = 0;
    stubApi(() => {
      calls += 1;
      return calls === 1
        ? answer(200, NOT_STARTED)
        : answer(500, { error: "kaputt" });
    });
    renderShell("/subsystems/dashboard");
    await screen.findByText(/make run/);
    act(() => chooseLanguage("en"));
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/did not load: .*kaputt/)).toBeTruthy();
    expect(screen.queryByText(/make run/)).toBeNull();
  });

  it("shows the error of the server and loads again on „Erneut prüfen“", async () => {
    let calls = 0;
    const fetchMock = stubApi(() => {
      calls += 1;
      return calls === 1
        ? answer(500, { error: "Die Datei subsystems.json ist kaputt" })
        : answer(200, NOT_STARTED);
    });
    renderShell("/subsystems/dashboard");
    expect(await screen.findByText(/subsystems\.json ist kaputt/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Erneut prüfen" }));
    expect(await screen.findByText(/make run/)).toBeTruthy();
    expect(
      fetchMock.mock.calls.filter(([u]) => String(u) === "/api/subsystems")
        .length,
    ).toBeGreaterThanOrEqual(2);
  });
});
