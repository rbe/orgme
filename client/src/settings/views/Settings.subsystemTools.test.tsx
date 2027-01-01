// id: ADR-0025
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AppSettings } from "../../../../shared/src/journal/journalTypes.ts";
import { MemoryRouter } from "react-router-dom";
import type { AiState } from "../../../../shared/src/ai/aiTypes.ts";
import { LOCAL_AI, NO_AI_SET_UP } from "../../ai/testing/aiStates.ts";
import { Settings } from "./Settings.tsx";

// Einstellungen → KI-Assistent: one switch „Werkzeuge von {name}“ for each
// listed subsystem, saved as `aiSubsystemTools`.

const BASE: AppSettings = {
  dataDir: "/data",
  meName: "Owner",
  meId: "me",
  aiThinking: false,
  aiCaptureClassify: false,
  aiSubsystemTools: {},
  mcpServers: [],
};

function json(body: unknown) {
  return {
    ok: true,
    status: 200,
    statusText: "",
    json: async () => body,
  } as unknown as Response;
}

function sub(name: string, tools = true, state = "started") {
  return {
    name,
    state,
    version: "1",
    detail: null,
    startHint: "",
    exports: false,
    imports: false,
    tools,
  };
}

function renderSettings(
  settings: AppSettings & { aiSubsystemTools?: Record<string, boolean> },
  subsystems: ReturnType<typeof sub>[],
  ai: AiState = LOCAL_AI,
) {
  const saved: Record<string, unknown>[] = [];
  let stored: AppSettings = settings;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/settings" && init?.method === "POST") {
        const change = JSON.parse(String(init.body)) as Partial<AppSettings>;
        saved.push(change);
        stored = { ...stored, ...change };
        return json({ ok: true });
      }
      if (url === "/api/settings") return json(stored);
      if (url === "/api/subsystems") return json({ subsystems });
      if (url === "/api/ai/status") return json(ai);
      throw new Error(`unexpected ${url}`);
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { saved };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Einstellungen — Werkzeuge von Subsystemen", () => {
  it("shows one switch per subsystem, with its state from the settings", async () => {
    renderSettings({ ...BASE, aiSubsystemTools: { reelbox: true } }, [
      sub("reelbox"),
      sub("transcripts"),
    ]);

    const reelbox = await screen.findByRole("switch", {
      name: "Werkzeuge von reelbox",
    });
    const transcripts = screen.getByRole("switch", {
      name: "Werkzeuge von transcripts",
    });
    await waitFor(() =>
      expect(reelbox.getAttribute("aria-checked")).toBe("true"),
    );
    expect(transcripts.getAttribute("aria-checked")).toBe("false");
    expect(
      screen.getAllByText(
        /Daten von reelbox gehen an Ollama \(localhost:11434\)/,
      ),
    ).toHaveLength(1);
  });

  it("shows a switch without tools only while it is on, so that it can be turned off", async () => {
    renderSettings({ ...BASE, aiSubsystemTools: { reelbox: true } }, [
      sub("reelbox", false),
      sub("dashboard", false),
      sub("erechnung", false, "not-started"),
    ]);
    await screen.findByRole("switch", { name: "Werkzeuge von reelbox" });
    expect(screen.queryByLabelText("Werkzeuge von dashboard")).toBeNull();
    expect(screen.queryByLabelText("Werkzeuge von erechnung")).toBeNull();
  });

  it("toggles a switch and saves aiSubsystemTools", async () => {
    const { saved } = renderSettings(BASE, [sub("reelbox")]);

    const toggle = await screen.findByRole("switch", {
      name: "Werkzeuge von reelbox",
    });
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(toggle.getAttribute("aria-checked")).toBe("true"),
    );

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({ aiSubsystemTools: { reelbox: true } });
  });

  it("shows nothing while no subsystem is listed", async () => {
    renderSettings(BASE, []);
    await screen.findByLabelText("Dein Name (@me)");
    expect(screen.queryByLabelText(/Werkzeuge von/)).toBeNull();
  });

  it("shows the switches without an AI, because /mcp uses them too", async () => {
    renderSettings(BASE, [sub("reelbox")], NO_AI_SET_UP);
    expect(
      await screen.findByRole("switch", { name: "Werkzeuge von reelbox" }),
    ).toBeTruthy();
    expect(screen.queryByText(/reelbox gehen an Ollama/)).toBeNull();
  });
});
