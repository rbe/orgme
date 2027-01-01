// id: ADR-0026
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { chooseLanguage } from "../../core/lib/language.ts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RecycleBin } from "./RecycleBin.tsx";

// „Papierkorb“ lists deleted entries and entities. It restores one, or
// deletes it for good after a question.

const ENTRY = { id: "e1", type: "task", date: "2026-03-05", content: "Alt" };
const ENTITY = {
  id: "p1",
  type: "person",
  name: "Mia",
  created_at: "2026-03-01T10:00:00Z",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function renderBin(bin: unknown, status = 200): string[] {
  const writes: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method !== "GET") writes.push(`${method} ${String(input)}`);
      return new Response(JSON.stringify(bin), {
        status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <RecycleBin />
    </QueryClientProvider>,
  );
  return writes;
}

describe("RecycleBin", () => {
  it("restores an entry and an entity", async () => {
    const writes = renderBin({ entries: [ENTRY], entities: [ENTITY] });
    expect(await screen.findByText("2 im Papierkorb")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Wiederherstellen: Alt" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Wiederherstellen: Mia" }),
    );
    await waitFor(() =>
      expect(writes).toEqual([
        "POST /api/entries/e1/restore",
        "POST /api/entities/p1/restore",
      ]),
    );
  });

  it("deletes for good only after a yes", async () => {
    const answer = vi.fn(() => false);
    vi.stubGlobal("confirm", answer);
    const writes = renderBin({ entries: [ENTRY], entities: [] });
    const row = (await screen.findByText("Alt")).closest("li")!;
    const purge = within(row).getByText("Endgültig löschen");
    fireEvent.click(purge);
    expect(answer).toHaveBeenCalledOnce();
    expect(writes).toEqual([]);

    answer.mockReturnValue(true);
    fireEvent.click(purge);
    await waitFor(() => expect(writes).toEqual(["POST /api/entries/e1/purge"]));
  });

  it("does not show a failed read as an empty bin", async () => {
    renderBin({ error: "kaputt" }, 500);
    expect(
      await screen.findByText("Der Papierkorb konnte nicht geladen werden."),
    ).toBeTruthy();
    expect(screen.queryByText("Der Papierkorb ist leer.")).toBeNull();
  });

  it("names the buttons of a long note by its first line", async () => {
    renderBin({
      entries: [{ ...ENTRY, content: `${"Garten ".repeat(20)}\nZeile 2` }],
      entities: [],
    });
    const button = await screen.findByRole("button", { name: /^Wieder/ });
    expect(button.getAttribute("aria-label")).toMatch(/Gart…$/);
  });

  it("shows the empty bin in English", async () => {
    renderBin({ entries: [], entities: [] });
    expect(await screen.findByText("Der Papierkorb ist leer.")).toBeTruthy();
    act(() => chooseLanguage("en"));
    expect(screen.getByText("The recycle bin is empty.")).toBeTruthy();
  });
});
