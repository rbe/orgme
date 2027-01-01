// id: ADR-0011 ADR-0026
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { chooseLanguage } from "../../core/lib/language.ts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { Timeline } from "./Timeline.tsx";
import type { Entry } from "../../core/lib/api.ts";

/**
 * The timeline lists the journal entries by day, newest day first, 30 per
 * page. With `?q=` of two or more letters it shows the search results
 * instead.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function entry(over: Partial<Entry>): Entry {
  return {
    id: "e",
    date: "2026-01-02",
    time: "09:00",
    type: "note",
    content: "",
    status: null,
    priority: null,
    complexity: null,
    deadline: null,
    follow_up: null,
    repeat: null,
    deleted: 0,
    created_at: "",
    updated_at: "",
    file_path: "",
    entities: [],
    ...over,
  } as Entry;
}

/** Answers `/api/entries` with `list`, `/api/search` with `found`, and the search in the subsystems with no hit. */
function stubTimeline(
  list: Entry[],
  found: Entry[] = [],
  subsystemItems: unknown[] = [],
): string[] {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      let body: unknown = {};
      if (url.startsWith("/api/subsystems/search"))
        body = { hits: [], problems: [] };
      else if (url.startsWith("/api/subsystems/timeline"))
        body = { items: subsystemItems, problems: [] };
      else if (url.startsWith("/api/entries")) body = list;
      else if (url.startsWith("/api/search")) body = found;
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => body,
      } as unknown as Response;
    }),
  );
  return urls;
}

function renderTimeline(path = "/timeline") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Timeline />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Timeline", () => {
  it("groups entries by day, newest day first", async () => {
    stubTimeline([
      entry({ id: "a", date: "2026-03-01", content: "Älterer Tag" }),
      entry({ id: "b", date: "2026-03-05", content: "Neuerer Tag eins" }),
      entry({ id: "c", date: "2026-03-05", content: "Neuerer Tag zwei" }),
    ]);
    const { container } = renderTimeline();
    await screen.findByText("Älterer Tag");
    const counts = [...container.querySelectorAll(".timeline-day-count")].map(
      (el) => el.textContent,
    );
    expect(counts).toEqual(["2", "1"]);
    const first = container.querySelector(".timeline-day")!;
    expect(first.textContent).toContain("Neuerer Tag eins");
    expect(first.textContent).not.toContain("Älterer Tag");
  });

  it("disables „Älter“ when a page has fewer than 30 entries", async () => {
    stubTimeline([entry({ id: "a", content: "Nur einer" })]);
    renderTimeline();
    await screen.findByText("Nur einer");
    expect(
      (screen.getByLabelText("Ältere Einträge") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByLabelText("Neuere Einträge") as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("asks for the next 30 entries with „Älter“ when the page is full", async () => {
    const page = Array.from({ length: 30 }, (_, i) =>
      entry({ id: `e${i}`, content: `Eintrag ${i}` }),
    );
    const urls = stubTimeline(page);
    renderTimeline();
    await screen.findByText("Eintrag 0");
    fireEvent.click(screen.getByLabelText("Ältere Einträge"));
    await waitFor(() => {
      expect(urls).toContain("/api/entries?limit=30&offset=30");
    });
  });

  it("shows the search results for `?q=` and says when there are none", async () => {
    const urls = stubTimeline([entry({ id: "a", content: "Nicht gesucht" })]);
    renderTimeline("/timeline?q=Garten");
    expect(
      await screen.findByText("Keine Ergebnisse für „Garten“."),
    ).toBeTruthy();
    expect(urls).toContain("/api/search?q=Garten");
    expect(urls.some((u) => u.startsWith("/api/entries"))).toBe(false);
    expect(screen.queryByLabelText("Ältere Einträge")).toBeNull();
  });

  it("shows the hits of the subsystems above the entries", async () => {
    stubTimeline([], [entry({ id: "a", content: "Garten gießen" })]);
    const inner = fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).startsWith("/api/subsystems/search")
          ? new Response(
              JSON.stringify({
                hits: [
                  {
                    subsystem: "reelbox",
                    title: "Gartenfilm",
                    text: "",
                    date: null,
                    href: "downloads",
                  },
                ],
                problems: [],
              }),
              { headers: { "content-type": "application/json" } },
            )
          : inner(input),
      ),
    );
    renderTimeline("/timeline?q=Garten");
    const hit = await screen.findByText("Gartenfilm");
    const found = await screen.findByText("Garten gießen");
    expect(
      hit.compareDocumentPosition(found) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("says that a filter matches nothing, in German and English", async () => {
    stubTimeline([]);
    renderTimeline("/timeline?type=event");
    expect(await screen.findByText("Keine Einträge dieser Art.")).toBeTruthy();
    act(() => chooseLanguage("en"));
    expect(screen.getByText("No entries of this kind.")).toBeTruthy();
  });

  it("goes back from an older page that did not load", async () => {
    const page = Array.from({ length: 30 }, (_, i) =>
      entry({ id: `e${i}`, content: `Eintrag ${i}` }),
    );
    stubTimeline(page);
    const inner = fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("offset=30")) throw new Error("offline");
        return inner(input);
      }),
    );
    renderTimeline();
    await screen.findByText("Eintrag 0");
    fireEvent.click(screen.getByLabelText("Ältere Einträge"));
    expect(
      await screen.findByText("Die Einträge konnten nicht geladen werden."),
    ).toBeTruthy();
    expect(screen.queryByText("Eintrag 0")).toBeNull();
    fireEvent.click(screen.getByLabelText("Neuere Einträge"));
    expect(await screen.findByText("Eintrag 0")).toBeTruthy();
  });

  it("shows a reelbox download on its day and asks the days of the page", async () => {
    const urls = stubTimeline(
      [entry({ id: "a", date: "2026-03-01", content: "Tagebuch" })],
      [],
      [
        {
          subsystem: "reelbox",
          date: "2026-03-04",
          title: "Talk",
          text: "Youtube/ada/Talk [x].mp4",
          href: "downloads?path=Talk.mp4",
        },
      ],
    );
    const { container } = renderTimeline();
    const link = await screen.findByRole("link", { name: "Talk" });
    expect(link.getAttribute("href")).toBe(
      "/subsystems/reelbox/downloads?path=Talk.mp4",
    );
    const counts = [...container.querySelectorAll(".timeline-day-count")].map(
      (el) => el.textContent,
    );
    expect(counts).toEqual(["1", "1"]);
    expect(
      urls.some((u) =>
        u.startsWith("/api/subsystems/timeline?from=1970-01-01&to="),
      ),
    ).toBe(true);
  });

  it("asks the subsystems for the days from the oldest entry of a full page", async () => {
    const page = Array.from({ length: 30 }, (_, i) =>
      entry({ id: `e${i}`, date: "2026-12-10", content: `Eintrag ${i}` }),
    );
    const urls = stubTimeline(page);
    renderTimeline();
    await screen.findByText("Eintrag 0");
    await waitFor(() => {
      expect(
        urls.some((u) =>
          u.startsWith("/api/subsystems/timeline?from=2026-12-10&to="),
        ),
      ).toBe(true);
    });
    fireEvent.click(screen.getByLabelText("Ältere Einträge"));
    await waitFor(() => {
      expect(urls).toContain(
        "/api/subsystems/timeline?from=2026-12-09&to=2026-12-09",
      );
    });
    // Never the days of the page before under the new upper day.
    expect(urls.filter((u) => u.includes("to=2026-12-09"))).toHaveLength(1);
  });
});
