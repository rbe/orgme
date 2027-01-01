// id: ADR-0006
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EntryCard } from "../../journal/components/EntryCard.tsx";
import type { Entry } from "../../../../shared/src/kernel/types.ts";

/**
 * Regression guard for the ✕-clear vs. blur race in EntryCard's inline
 * deadline/follow_up editors (client/src/journal/components/EntryCard.tsx):
 * the ✕ button fired `saveField(field, "")` on `onMouseDown`, and the date
 * input's `onBlur` — triggered a moment later by the browser moving focus to
 * the ✕ button — unconditionally fired `saveField(field, e.target.value)`
 * with the input's STILL-OLD value. Two concurrent `PUT /entries/:id`
 * requests, last write wins, and the cleared deadline could reappear.
 *
 * This fails against the pre-fix code: onBlur had no guard at all, so
 * clicking ✕ always produced a second PUT carrying the stale
 * "2026-09-20" — the `puts` assertion below catches exactly that request.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ENTRY: Entry = {
  id: "e1",
  date: "2026-09-10",
  time: null,
  type: "task",
  content: "Steuererklärung einreichen",
  status: "open",
  priority: null,
  complexity: null,
  deadline: "2026-09-20",
  follow_up: null,
  repeat: null,
  duration: null,
  last_day: null,
  location: null,
  deleted: 0,
  created_at: "2026-09-10T08:00:00.000Z",
  updated_at: "2026-09-10T08:00:00.000Z",
  file_path: "2026-09-10.md",
  entities: [],
};

function stubFetch() {
  const puts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("/api/entries/") && init?.method === "PUT") {
        const body = init.body ? JSON.parse(String(init.body)) : {};
        puts.push(body);
        return {
          ok: true,
          status: 200,
          headers: { get: () => "application/json" },
          json: async () => ({ ...ENTRY, ...body }),
        } as unknown as Response;
      }
      // /api/settings and anything else this render touches.
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => ({}),
      } as unknown as Response;
    }),
  );
  return puts;
}

function renderCard() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={qc}>
      <EntryCard entry={ENTRY} />
    </QueryClientProvider>,
  );
}

describe("EntryCard — deadline clear vs. blur race (bug #3)", () => {
  it("never resends the stale deadline after the ✕ button is clicked", async () => {
    const puts = stubFetch();
    renderCard();

    // Open the inline deadline editor.
    fireEvent.click(screen.getByRole("button", { name: /^Frist:/ }));

    const dateInput = await screen.findByDisplayValue("2026-09-20");
    const clearBtn = screen.getByRole("button", { name: "Frist entfernen" });

    // Reproduce the real browser order: mousedown on ✕ fires first (and
    // moves focus away from the date input), THEN the date input's blur
    // fires — with the input's DOM value still untouched ("2026-09-20").
    fireEvent.mouseDown(clearBtn);
    fireEvent.blur(dateInput);

    await waitFor(() => {
      expect(puts.length).toBeGreaterThanOrEqual(1);
    });
    // Let any second, stale-value request (the bug) land before asserting.
    await new Promise((r) => setTimeout(r, 20));

    expect(puts).toEqual([{ deadline: "" }]);
  });
});
