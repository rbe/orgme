// id: ADR-0007
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

// The agent's thread checkpoint holds the conversation and appends what each
// request carries. `AgentChat` used to send its whole transcript every turn,
// so every earlier turn was stored again and the provider received 1, then
// 5, then 11 messages (ORGME-AGENT-HISTORY).

const sent = vi.hoisted(
  () => [] as Array<{ messages: unknown[]; threadId?: string }>,
);

vi.mock("../../core/lib/api.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../core/lib/api.ts")>()),
  streamAgent: (
    body: { messages: unknown[]; threadId?: string },
    onEvent: (e: { type: string; content?: string }) => void,
  ) => {
    sent.push(body);
    onEvent({ type: "token", content: `Antwort ${sent.length}` });
    onEvent({ type: "done" });
    return () => {};
  },
}));

const { AgentChat } = await import("./AgentChat.tsx");

afterEach(() => {
  cleanup();
  sent.length = 0;
});

describe("AgentChat", () => {
  it("sends each turn's new message only, into one thread", async () => {
    render(<AgentChat onApplyContent={() => {}} onClose={() => {}} />);
    const box = screen.getByPlaceholderText(/Nachricht…/);
    const say = (text: string) => {
      fireEvent.change(box, { target: { value: text } });
      fireEvent.click(screen.getByLabelText("Nachricht senden"));
    };

    say("Was steht heute an?");
    await screen.findByText("Antwort 1");
    say("Und morgen?");
    await screen.findByText("Antwort 2");

    expect(sent.map((b) => b.messages)).toEqual([
      [{ role: "user", content: "Was steht heute an?" }],
      [{ role: "user", content: "Und morgen?" }],
    ]);
    expect(sent[1].threadId).toBe(sent[0].threadId);
  });
});

// `get_entry` reads only the saved entry. Without the editor text in the turn,
// the agent answered about the last saved version of a note being edited.
describe("buildAgentSystemPrompt", () => {
  it("carries the editor text when the note is being edited", async () => {
    const { buildAgentSystemPrompt } = await import("./AgentChat.tsx");
    const prompt = buildAgentSystemPrompt({
      entryId: "e1",
      entryType: "note",
      draftContent: "Noch nicht gespeichert",
    });
    expect(prompt).toContain(
      "<editor_text>\nNoch nicht gespeichert\n</editor_text>",
    );
    expect(prompt).not.toContain("call get_entry");
  });

  it("points to get_entry when no editor text is given", async () => {
    const { buildAgentSystemPrompt } = await import("./AgentChat.tsx");
    const prompt = buildAgentSystemPrompt({ entryId: "e1" });
    expect(prompt).toContain('call get_entry with id="e1"');
    expect(prompt).not.toContain("<editor_text>");
  });
});

describe("AgentChat with editor text", () => {
  it("sends the editor text of the moment the user sends", async () => {
    const view = render(
      <AgentChat
        draftContent="Erste Fassung"
        onApplyContent={() => {}}
        onClose={() => {}}
        entryId="e1"
      />,
    );
    // The checkpoint lookup must settle before the input is shown.
    const box = await screen.findByPlaceholderText(/Nachricht…/);
    view.rerender(
      <AgentChat
        draftContent="Zweite Fassung"
        onApplyContent={() => {}}
        onClose={() => {}}
        entryId="e1"
      />,
    );
    fireEvent.change(box, { target: { value: "Kürze das" } });
    fireEvent.click(screen.getByLabelText("Nachricht senden"));
    await screen.findByText("Antwort 1");
    const body = sent[0] as { systemPrompt?: string };
    expect(body.systemPrompt).toContain("Zweite Fassung");
    expect(body.systemPrompt).not.toContain("Erste Fassung");
  });
});

describe("AgentChat without a note", () => {
  it("sends the named thread and no system prompt; the server holds the base prompt", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => ({ exists: false }),
      })),
    );
    render(<AgentChat threadId="assistant" />);
    const box = await screen.findByPlaceholderText(/Nachricht…/);
    fireEvent.change(box, { target: { value: "Hallo" } });
    fireEvent.click(screen.getByLabelText("Nachricht senden"));
    await screen.findByText("Antwort 1");
    expect(sent[0]).toEqual({
      messages: [{ role: "user", content: "Hallo" }],
      threadId: "assistant",
    });
    expect(screen.queryByRole("button", { name: "Schließen" })).toBeNull();
    vi.unstubAllGlobals();
  });

  it("builds no context without a note", async () => {
    const { buildAgentSystemPrompt } = await import("./AgentChat.tsx");
    expect(buildAgentSystemPrompt({})).toBe("");
  });
});

// The checkpoint kept every earlier turn, but „Fortsetzen“ opened an empty
// transcript, so the user could not see what the agent still remembered
// (ORGME-AGENT-RESUME-HISTORY).
describe("AgentChat continuing a stored thread", () => {
  function stubThread(body: unknown) {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      json: async () => (init?.method === "DELETE" ? { ok: true } : body),
    }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  afterEach(() => vi.unstubAllGlobals());

  const stored = {
    exists: true,
    messages: [
      { role: "user", content: "Was steht heute an?" },
      {
        role: "assistant",
        content: "Zwei Aufgaben.",
        toolCalls: [{ tool: "list_tasks", input: {}, output: "2 Aufgaben" }],
      },
    ],
  };

  it("shows the earlier turns after „Fortsetzen“", async () => {
    stubThread(stored);
    render(<AgentChat threadId="assistant" />);
    fireEvent.click(await screen.findByRole("button", { name: "Fortsetzen" }));
    expect(screen.getByText("Was steht heute an?")).toBeTruthy();
    expect(screen.getByText("Zwei Aufgaben.")).toBeTruthy();
    expect(screen.getByText("list_tasks")).toBeTruthy();
  });

  it("adds a new turn after the earlier ones and sends only the new message", async () => {
    stubThread(stored);
    render(<AgentChat threadId="assistant" />);
    fireEvent.click(await screen.findByRole("button", { name: "Fortsetzen" }));
    fireEvent.change(screen.getByPlaceholderText(/Nachricht…/), {
      target: { value: "Und morgen?" },
    });
    fireEvent.click(screen.getByLabelText("Nachricht senden"));
    await screen.findByText("Antwort 1");
    expect(screen.getByText("Zwei Aufgaben.")).toBeTruthy();
    expect(sent[0]!.messages).toEqual([
      { role: "user", content: "Und morgen?" },
    ]);
  });

  it("shows no earlier turn after „Neu starten“", async () => {
    stubThread(stored);
    render(<AgentChat threadId="assistant" />);
    fireEvent.click(await screen.findByRole("button", { name: "Neu starten" }));
    await screen.findByPlaceholderText(/Nachricht…/);
    expect(screen.queryByText("Was steht heute an?")).toBeNull();
  });
});
