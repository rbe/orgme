// id: ADR-0001
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CaptureBar } from "./CaptureBar.tsx";
import { AssistantPanelProvider } from "../../ai/lib/assistantPanel.tsx";

/**
 * Regression guard for the calendar-staleness bug: `["calendar", month]`
 * (client/src/calendar/views/Calendar.tsx) used to never be invalidated by
 * ANY mutation. Creating an event via the CaptureBar left it invisible on
 * /calendar until an unrelated remount refetched the query (staleTime is
 * 10s and nothing else triggers a refetch).
 *
 * This fails against the pre-fix code because `createEntryMutation`'s
 * `onSuccess` only invalidated ["entries"] and ["todos"] — the seeded
 * ["calendar", "2026-09"] entry below stayed `isInvalidated: false` forever.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubFetch() {
  const calls: { method: string; url: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ method: init?.method ?? "GET", url });
      const body = url.startsWith("/api/settings")
        ? { meName: "Alex" }
        : url.startsWith("/api/entities")
          ? []
          : url.startsWith("/api/entries")
            ? {
                id: "e1",
                content: "event: Teammeeting",
                type: "event",
                date: "2026-09-11",
                entities: [],
              }
            : {};
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => body,
      } as unknown as Response;
    }),
  );
  return calls;
}

describe("CaptureBar — calendar cache invalidation (bug #1)", () => {
  it("invalidates the calendar query when a new entry is created", async () => {
    stubFetch();
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    // Seed a calendar query as if the Calendar view had already loaded this
    // month — mirrors the ["calendar", month] key from Calendar.tsx.
    qc.setQueryData(["calendar", "2026-09"], []);
    expect(qc.getQueryState(["calendar", "2026-09"])?.isInvalidated).toBe(
      false,
    );

    render(
      <QueryClientProvider client={qc}>
        <AssistantPanelProvider>
          <CaptureBar />
        </AssistantPanelProvider>
      </QueryClientProvider>,
    );

    const textarea = screen.getByPlaceholderText(/Was gibt's Neues\?/);
    fireEvent.change(textarea, { target: { value: "event: Teammeeting" } });
    fireEvent.keyDown(textarea, { key: "Enter" });

    await waitFor(() => {
      expect(qc.getQueryState(["calendar", "2026-09"])?.isInvalidated).toBe(
        true,
      );
    });
  });
});
