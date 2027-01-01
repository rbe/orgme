// id: ADR-0007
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

// Einstellungen → KI-Assistent (ADR-0007 decision 10): the switch
// „Eingaben mit KI einordnen“ is off until the owner turns it on, names who
// receives the captures, and is saved with the other settings.

const BASE: AppSettings = {
  dataDir: "/data",
  meName: "Alex",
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

function renderSettings(settings: AppSettings, ai: AiState = LOCAL_AI) {
  const saved: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/settings" && init?.method === "POST") {
        saved.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return json({ ok: true });
      }
      if (url === "/api/settings") return json(settings);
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

describe("Einstellungen — Eingaben mit KI einordnen", () => {
  it("is off, names the receiver, and saves the owner's choice", async () => {
    const { saved } = renderSettings(BASE);

    const toggle = await screen.findByRole("switch", {
      name: "Eingaben mit KI einordnen",
    });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(
      screen.getByText(/!Frist\) gehen an Ollama \(localhost:11434\)/),
    ).toBeTruthy();

    fireEvent.click(toggle);

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({ aiCaptureClassify: true });
  });

  it("is hidden without an AI", async () => {
    renderSettings(BASE, NO_AI_SET_UP);
    await screen.findByLabelText("Dein Name (@me)");
    expect(
      screen.queryByRole("switch", { name: "Eingaben mit KI einordnen" }),
    ).toBeNull();
  });
});
