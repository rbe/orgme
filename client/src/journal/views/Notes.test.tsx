// id: ADR-0011 ADR-0026 ADR-2027-01-01-n4s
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
import { Notes } from "./Notes.tsx";
import type { Entry } from "../../core/lib/api.ts";

vi.mock("../../ai/components/NoteAgentChat.tsx", () => ({
  NoteAgentChat: ({
    onApplyContent,
  }: {
    onApplyContent: (content: string) => void;
  }) => (
    <button type="button" onClick={() => onApplyContent("- [ ] Neuer Text")}>
      Antwort nehmen
    </button>
  ),
}));

/**
 * „Notizen“ lists the note entries. A click expands a card, a second click
 * on its text opens the editor. The editor writes each change with
 * `PUT /api/entries/:id`, and „Fertig“ closes it.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function note(over: Partial<Entry>): Entry {
  return {
    id: "n1",
    date: "2026-11-20",
    time: "09:00",
    type: "note",
    content: "Alter Text",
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

type Call = { url: string; method: string; body?: unknown };

/** Answers the note list with `notes` and records each request. */
function stubNotes(notes: Entry[]): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });
      const answer = url.startsWith("/api/entries?")
        ? notes
        : { ...notes[0], ...(body as object) };
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => answer,
      } as unknown as Response;
    }),
  );
  return calls;
}

function renderNotes() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Notes />
    </QueryClientProvider>,
  );
}

/** Expands the note card and opens its editor. */
async function openEditor() {
  fireEvent.click(await screen.findByRole("button", { name: /ausklappen$/ }));
  fireEvent.click(screen.getByText("Alter Text"));
  await screen.findByRole("textbox", { name: "Notiz-Editor" });
}

describe("Notes view: editing a note", () => {
  it("opens the editor with the answer of the assistant, and stores it", async () => {
    const calls = stubNotes([note({})]);
    renderNotes();
    fireEvent.click(await screen.findByRole("button", { name: /ausklappen$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Agent" }));
    fireEvent.click(screen.getByRole("button", { name: "Antwort nehmen" }));
    expect(
      await screen.findByRole("textbox", { name: "Notiz-Editor" }),
    ).toBeTruthy();

    // To close the card stores what still waits.
    fireEvent.click(screen.getByRole("button", { name: /einklappen$/ }));

    await waitFor(() =>
      expect(
        screen.queryByRole("textbox", { name: "Notiz-Editor" }),
      ).toBeNull(),
    );
    // The note stays a note while its editor is open, and becomes a task then.
    const puts = calls.filter((c) => c.method === "PUT");
    expect(puts[0].url).toBe("/api/entries/n1");
    expect(puts[0].body).toMatchObject({
      content: "- [ ] Neuer Text",
      type: "note",
      opened: { content: "Alter Text" },
    });
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "PUT")[1]?.body).toEqual({
        type: "task",
      }),
    );
  });

  it("closes the editor without a write when nothing changed", async () => {
    const calls = stubNotes([note({})]);
    renderNotes();
    await openEditor();

    fireEvent.click(screen.getByRole("button", { name: "Fertig" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("textbox", { name: "Notiz-Editor" }),
      ).toBeNull(),
    );
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("opens the editor with „Bearbeiten“, without a click on the text", async () => {
    stubNotes([note({})]);
    renderNotes();
    fireEvent.click(await screen.findByRole("button", { name: /ausklappen$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Bearbeiten" }));
    expect(
      await screen.findByRole("textbox", { name: "Notiz-Editor" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fertig" }));
    const edit = await screen.findByRole("button", { name: "Bearbeiten" });
    await waitFor(() => expect(document.activeElement).toBe(edit));
  });

  it("has the editor and its toolbar in English", async () => {
    stubNotes([note({})]);
    renderNotes();
    act(() => chooseLanguage("en"));
    fireEvent.click(
      await screen.findByRole("button", { name: /^Expand the note/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(
      await screen.findByRole("textbox", { name: "Note editor" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("toolbar", { name: "Formatting toolbar" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bullet list" })).toBeTruthy();
  });
});

describe("Notes view: the list", () => {
  it("asks for every note, without a limit", async () => {
    const calls = stubNotes([note({})]);
    renderNotes();
    await screen.findByRole("button", { name: /ausklappen$/ });
    expect(calls[0]?.url).toBe("/api/entries?type=note");
  });
});

describe("Notes view: without a list", () => {
  it("does not show a failed read as an empty list, and loads again", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    renderNotes();
    expect(
      await screen.findByText("Die Notizen konnten nicht geladen werden."),
    ).toBeTruthy();
    stubNotes([]);
    fireEvent.click(screen.getByRole("button", { name: "Neu laden" }));
    expect(await screen.findByText(/^Noch keine Notizen\./)).toBeTruthy();
  });
});
