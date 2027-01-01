// id: ADR-0026
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { Layout } from "../../core/components/Layout.tsx";
import { SubsystemPage } from "./SubsystemPage.tsx";
import type { SubsystemList } from "../../core/lib/api.ts";

// ADR-0026 decision 7: OrgMe builds in the UI package of rbe/emailtodisk. Its
// group shows in the bar, and the overview page calls the API of corpus serve
// only through the forwarding route of the OrgMe server.

const SETTINGS = { meName: "Ich", meId: "me", mcpServers: [] };
const OVERVIEW_API = "/api/subsystems/emailtodisk/api/overview";
const START_HINT = "Im Repository rbe/emailtodisk mit „make run“ starten.";
// The package shows German or English, as the reader chose before.
const NO_INDEX = /^(Das Archiv hat keinen Index|The archive has no index)$/;
const UNIT_API = "/api/subsystems/emailtodisk/api/unit?path=2024%2Fa-unit";
const LOOKUPS_API = "/api/subsystems/emailtodisk/api/lookups";
const NO_UNIT = /^(Die Einheit existiert nicht|The unit does not exist)$/;

function emailtodisk(state: "started" | "not-started"): SubsystemList {
  return {
    subsystems: [
      {
        name: "emailtodisk",
        state,
        version: state === "started" ? "0.2.0" : null,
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
    if (url === UNIT_API) return answer(404, { error: "no such unit" });
    if (url === LOOKUPS_API) return answer(200, { event_kinds: [] });
    if (url === OVERVIEW_API) {
      return answer(200, { has_index: false, built_at: "" });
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

describe("emailtodisk UI package in OrgMe", () => {
  it("shows the group of the UI package in the bar", async () => {
    stubApi(emailtodisk("started"));
    renderShell("/today");
    const group = await screen.findByRole("group", { name: "EmailToDisk" });
    const overview = screen.getByRole("link", {
      name: "EmailToDisk: Übersicht",
    });
    const query = screen.getByRole("link", { name: "EmailToDisk: Suche" });
    expect(group.contains(overview)).toBe(true);
    expect(overview.getAttribute("href")).toBe("/subsystems/emailtodisk/");
    expect(query.getAttribute("href")).toBe("/subsystems/emailtodisk/query");
  });

  it("shows the overview of a started emailtodisk through the forwarding route", async () => {
    const fetchMock = stubApi(emailtodisk("started"));
    renderShell("/subsystems/emailtodisk");
    expect(await screen.findByRole("heading", { name: NO_INDEX })).toBeTruthy();
    expect(fetchMock.mock.calls.map(([u]) => String(u))).toContain(
      OVERVIEW_API,
    );
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).startsWith("http")),
    ).toBe(false);
  });

  it("loads the unit page of v0.3.0 through the forwarding route", async () => {
    const fetchMock = stubApi(emailtodisk("started"));
    // The unit page reads its unit from the address bar.
    window.history.pushState(
      {},
      "",
      "/subsystems/emailtodisk/unit?path=2024%2Fa-unit",
    );
    renderShell("/subsystems/emailtodisk/unit");
    expect(await screen.findByRole("heading", { name: NO_UNIT })).toBeTruthy();
    expect(fetchMock.mock.calls.map(([u]) => String(u))).toContain(UNIT_API);
    window.history.pushState({}, "", "/");
  });

  it("moves the first page to the mount place with a last slash, so a relative person link stays below it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/subsystems") {
          return answer(200, emailtodisk("started"));
        }
        if (url === "/api/settings") return answer(200, SETTINGS);
        if (url === OVERVIEW_API) {
          return answer(200, {
            has_index: true,
            built_at: "2026-12-14T10:00:00",
            people: [
              {
                key: "anna",
                name: "Anna Beispiel",
                address: "anna@example.test",
                conversation: "",
                records: 3,
              },
            ],
          });
        }
        return answer(200, { exists: false });
      }),
    );
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    function Where() {
      const { pathname } = useLocation();
      return <output aria-label="where">{pathname}</output>;
    }
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/subsystems/emailtodisk"]}>
          <Where />
          <Routes>
            <Route path="subsystems/:name/*" element={<SubsystemPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const person = await screen.findByRole("link", { name: /Anna Beispiel/ });
    const where = screen.getByRole("status", { name: "where" });
    expect(where.textContent).toBe("/subsystems/emailtodisk/");
    const href = person.getAttribute("href") ?? "";
    expect(
      new URL(href, `https://orgme.test${where.textContent}`).pathname,
    ).toBe("/subsystems/emailtodisk/person");
  });

  it("shows the status page with how to start an emailtodisk that does not answer", async () => {
    const fetchMock = stubApi(emailtodisk("not-started"));
    renderShell("/subsystems/emailtodisk");
    expect(await screen.findByText(START_HINT)).toBeTruthy();
    expect(fetchMock.mock.calls.map(([u]) => String(u))).not.toContain(
      OVERVIEW_API,
    );
  });
});
