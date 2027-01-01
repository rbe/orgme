// id: ADR-0007
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { AgentStreamEvent } from "../../core/lib/api.ts";

/**
 * „Stopp“ (ADR-0007 decision 11): while an answer runs, the send button is a
 * stop button, and Escape does the same. A stop cancels the stream, keeps
 * what arrived with the line „Gestoppt“, and cancels open confirm dialogs.
 */

const stream = vi.hoisted(() => ({
  emit: (_e: unknown) => {},
  cancelled: 0,
}));
const calls = vi.hoisted(() => ({ log: [] as string[] }));

vi.mock("../../core/lib/api.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../core/lib/api.ts")>()),
  streamAgent: (_body: unknown, onEvent: (e: unknown) => void) => {
    stream.emit = onEvent;
    return () => {
      stream.cancelled += 1;
    };
  },
}));

const { AgentChat } = await import("./AgentChat.tsx");

function emit(e: AgentStreamEvent) {
  act(() => stream.emit(e));
}

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.log.push(`${init?.method ?? "GET"} ${String(input)}`);
      return { ok: true, status: 204 } as unknown as Response;
    }),
  );
}

function ask(text: string) {
  fireEvent.change(screen.getByLabelText("Nachricht"), {
    target: { value: text },
  });
  fireEvent.click(screen.getByLabelText("Nachricht senden"));
}

afterEach(() => {
  cleanup();
  stream.cancelled = 0;
  calls.log = [];
  vi.unstubAllGlobals();
});

describe("AgentChat stop", () => {
  it("shows „Stopp“ while the answer runs and „Senden“ after it", () => {
    render(<AgentChat />);
    ask("Was steht an?");

    expect(screen.getByLabelText("Antwort stoppen")).toBeTruthy();
    expect(screen.queryByLabelText("Nachricht senden")).toBeNull();

    emit({ type: "token", content: "Nichts." });
    emit({ type: "done" });

    expect(screen.queryByLabelText("Antwort stoppen")).toBeNull();
    expect(screen.getByLabelText("Nachricht senden")).toBeTruthy();
  });

  it("cancels the stream and keeps the partial answer marked „Gestoppt“", () => {
    render(<AgentChat />);
    ask("Was steht an?");
    emit({ type: "tool_start", tool: "list_tasks", input: {} });
    emit({ type: "token", content: "Du hast zwei" });

    fireEvent.click(screen.getByLabelText("Antwort stoppen"));

    expect(stream.cancelled).toBe(1);
    expect(screen.getByText("Du hast zwei")).toBeTruthy();
    expect(screen.getByText("Gestoppt")).toBeTruthy();
    expect(screen.getByLabelText("Nachricht senden")).toBeTruthy();
  });

  it("stops on Escape", () => {
    render(<AgentChat />);
    ask("Was steht an?");
    emit({ type: "token", content: "Ich schaue" });

    fireEvent.keyDown(document, { key: "Escape" });

    expect(stream.cancelled).toBe(1);
    expect(screen.getByText("Gestoppt")).toBeTruthy();
    // Without tools, the early tokens are the answer, as after `done`.
    expect(screen.getByText("Ich schaue")).toBeTruthy();
  });

  it("cancels an open confirm dialog of the stopped answer, so nothing is sent", async () => {
    stubFetch();
    render(<AgentChat />);
    ask("Lade das Video");
    emit({
      type: "confirm",
      action: {
        id: "act-1",
        subsystem: "reelbox",
        tool: "reelbox_download",
        description: "Lädt ein Video herunter.",
        args: {},
        hosts: ["example.org"],
      },
    });
    expect(screen.getByText("Aktion bestätigen")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Antwort stoppen"));

    expect(screen.queryByText("Aktion bestätigen")).toBeNull();
    expect(
      screen.getByText("reelbox_download: abgebrochen, nichts gesendet."),
    ).toBeTruthy();
    await waitFor(() =>
      expect(calls.log).toEqual(["POST /api/ai/actions/act-1/cancel"]),
    );
  });
});
