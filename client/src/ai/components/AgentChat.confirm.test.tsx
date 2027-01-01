// id: ADR-0025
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
 * A subsystem tool that reaches the internet waits for the owner. The
 * `confirm` event of the agent stream opens a dialog; „Ausführen“ confirms,
 * „Abbrechen“ cancels, and the answer shows as a line in the transcript.
 */

const stream = vi.hoisted(() => ({
  emit: (_e: unknown) => {},
}));
const calls = vi.hoisted(() => ({ log: [] as string[] }));

vi.mock("../../core/lib/api.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../core/lib/api.ts")>()),
  streamAgent: (_body: unknown, onEvent: (e: unknown) => void) => {
    stream.emit = onEvent;
    return () => {};
  },
}));

const { AgentChat } = await import("./AgentChat.tsx");

function action(id: string, tool = "reelbox_download") {
  return {
    id,
    subsystem: "reelbox",
    tool,
    description: "Lädt ein Video herunter.",
    args: { url: "https://example.org/v/1", audioOnly: true },
    hosts: ["example.org"],
  };
}

function emit(e: AgentStreamEvent) {
  act(() => stream.emit(e));
}

function stubFetch(
  confirm: { ok: boolean; text: string } | "throw" = {
    ok: true,
    text: "Fertig",
  },
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.log.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/confirm")) {
        if (confirm === "throw") {
          return {
            ok: false,
            status: 404,
            statusText: "Not Found",
            json: async () => ({ error: "Aktion nicht gefunden" }),
          } as unknown as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => confirm,
        } as unknown as Response;
      }
      if (url.endsWith("/cancel")) {
        return { ok: true, status: 204 } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ exists: false }),
      } as unknown as Response;
    }),
  );
}

afterEach(() => {
  cleanup();
  calls.log = [];
  vi.unstubAllGlobals();
});

function ask() {
  fireEvent.change(screen.getByLabelText("Nachricht"), {
    target: { value: "Lade das Video" },
  });
  fireEvent.click(screen.getByLabelText("Nachricht senden"));
}

describe("AgentChat confirm", () => {
  it("opens the dialog with subsystem, tool, arguments and host", () => {
    stubFetch();
    render(<AgentChat />);
    ask();
    emit({ type: "confirm", action: action("a1") });

    const dialog = screen.getByRole("dialog", { name: "Aktion bestätigen" });
    expect(dialog.textContent).toContain(
      "reelbox möchte eine Verbindung ins Internet aufbauen.",
    );
    expect(dialog.textContent).toContain("reelbox_download");
    expect(dialog.textContent).toContain("Lädt ein Video herunter.");
    expect(dialog.textContent).toContain("url: https://example.org/v/1");
    expect(dialog.textContent).toContain("audioOnly: true");
    expect(dialog.textContent).toContain("Ziel: example.org");
  });

  it("confirms with the id and shows the result line", async () => {
    stubFetch({ ok: true, text: "Fertig" });
    render(<AgentChat />);
    ask();
    emit({ type: "confirm", action: action("a1") });

    fireEvent.click(screen.getByText("Ausführen"));

    await screen.findByText("reelbox_download: Fertig");
    expect(calls.log).toContain("POST /api/ai/actions/a1/confirm");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows a failure line when ok is false or the request throws", async () => {
    stubFetch({ ok: false, text: "Netz weg" });
    render(<AgentChat />);
    ask();
    emit({ type: "confirm", action: action("a1") });
    fireEvent.click(screen.getByText("Ausführen"));
    await screen.findByText("reelbox_download fehlgeschlagen: Netz weg");

    cleanup();
    stubFetch("throw");
    render(<AgentChat />);
    ask();
    emit({ type: "confirm", action: action("a2") });
    fireEvent.click(screen.getByText("Ausführen"));
    await screen.findByText(
      "reelbox_download fehlgeschlagen: Aktion nicht gefunden",
    );
  });

  it("disables „Ausführen“ while the confirm request runs", async () => {
    let release: () => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("/confirm")) {
          await new Promise<void>((r) => (release = r));
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, text: "Fertig" }),
          } as unknown as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ exists: false }),
        } as unknown as Response;
      }),
    );
    render(<AgentChat />);
    ask();
    emit({ type: "confirm", action: action("a1") });
    fireEvent.click(screen.getByText("Ausführen"));
    expect((screen.getByText("Ausführen") as HTMLButtonElement).disabled).toBe(
      true,
    );
    await act(async () => release());
    await screen.findByText("reelbox_download: Fertig");
  });

  it("cancels with „Abbrechen“, and Escape does the same", async () => {
    stubFetch();
    render(<AgentChat />);
    ask();
    emit({ type: "confirm", action: action("a1") });
    fireEvent.click(screen.getByText("Abbrechen"));
    await screen.findByText("reelbox_download: abgebrochen, nichts gesendet.");
    expect(calls.log).toContain("POST /api/ai/actions/a1/cancel");
    expect(calls.log.some((c) => c.endsWith("/confirm"))).toBe(false);

    emit({ type: "confirm", action: action("a2", "reelbox_grab") });
    fireEvent.keyDown(document, { key: "Escape" });
    await screen.findByText("reelbox_grab: abgebrochen, nichts gesendet.");
    expect(calls.log).toContain("POST /api/ai/actions/a2/cancel");
  });

  it("shows two confirm events one after the other", async () => {
    stubFetch();
    render(<AgentChat />);
    ask();
    emit({ type: "confirm", action: action("a1", "reelbox_download") });
    emit({ type: "confirm", action: action("a2", "reelbox_grab") });

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog").textContent).toContain(
      "reelbox_download",
    );

    fireEvent.click(screen.getByText("Ausführen"));
    await waitFor(() =>
      expect(screen.getByRole("dialog").textContent).toContain("reelbox_grab"),
    );
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(screen.getByText("Abbrechen"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  const aiAction = {
    ...action("t1", "ai_brave_search"),
    subsystem: "ai",
    inAnswer: true,
  };

  it("says that a tool of the AI service is not part of OrgMe, and then only that it is confirmed", async () => {
    // id: ADR-0007
    stubFetch({ ok: true, text: "" });
    render(<AgentChat />);
    ask();
    emit({ type: "confirm", action: aiAction });
    expect(screen.getByRole("dialog").textContent).toContain(
      "Der Assistent möchte ein Werkzeug benutzen, das nicht zu OrgMe gehört.",
    );

    fireEvent.click(screen.getByText("Ausführen"));

    await screen.findByText("ai_brave_search: bestätigt.");
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Antwort stoppen" }),
      ),
    );
  });

  it("closes the dialog of a call that nobody answered in time", async () => {
    // id: ADR-0007
    stubFetch();
    render(<AgentChat />);
    ask();
    emit({ type: "confirm", action: aiAction });
    emit({ type: "confirm_expired", action: aiAction });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByText(
        "ai_brave_search: nach 10 Minuten ohne Antwort abgelaufen, nichts gesendet.",
      ),
    ).toBeTruthy();
  });
});
