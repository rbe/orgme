// id: ADR-0025
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { Timeline } from "../../calendar/views/Timeline.tsx";
import type { SubsystemSearchResult } from "../../core/lib/api.ts";

// Slice 8 of P-4: the OrgMe search finds a transcript of reelbox. The
// timeline asks the OrgMe server, which asks each subsystem that announces
// search (rule 13 of rbe/orgme-contract), and links each hit to the page
// of the UI package.

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubSearch(result: SubsystemSearchResult): string[] {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      const body = url.startsWith("/api/subsystems/search") ? result : [];
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return urls;
}

function renderTimeline(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Timeline />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the OrgMe search in the subsystems", () => {
  it("links a transcript hit of reelbox to the transcript page of its UI package", async () => {
    const urls = stubSearch({
      hits: [
        {
          subsystem: "reelbox",
          title: "instagram/reel-1.txt",
          text: "… im Garten gepflanzt …",
          href: "transcripts?path=instagram/reel-1.mp4",
        },
      ],
      problems: [],
    });
    renderTimeline("/timeline?q=Garten");
    const link = await screen.findByRole("link", {
      name: "instagram/reel-1.txt",
    });
    expect(link.getAttribute("href")).toBe(
      "/subsystems/reelbox/transcripts?path=instagram/reel-1.mp4",
    );
    expect(screen.getByText("… im Garten gepflanzt …")).toBeTruthy();
    expect(screen.getByText("Reelbox")).toBeTruthy();
    expect(urls).toContain("/api/subsystems/search?q=Garten");
  });

  it("names a subsystem whose search answers outside the contract", async () => {
    stubSearch({
      hits: [],
      problems: [
        {
          subsystem: "reelbox",
          detail: "GET /search antwortet mit Status 500.",
        },
      ],
    });
    renderTimeline("/timeline?q=Garten");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Suche in Reelbox: GET /search antwortet mit Status 500.",
    );
  });

  it("asks the subsystems only for two or more letters", async () => {
    const urls = stubSearch({ hits: [], problems: [] });
    renderTimeline("/timeline?q=G");
    await screen.findByRole("heading", { name: "Timeline" });
    expect(urls.some((u) => u.startsWith("/api/subsystems/search"))).toBe(
      false,
    );
    expect(screen.queryByLabelText("Treffer in Subsystemen")).toBeNull();
  });
});
