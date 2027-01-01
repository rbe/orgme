// id: ADR-0007
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { AiState } from "../../../../shared/src/ai/aiTypes.ts";
import {
  AI_FAILED,
  AI_NOT_STARTED,
  CLOUD_AI,
  LOCAL_AI,
  NO_AI_SET_UP,
} from "../../ai/testing/aiStates.ts";
import { AI_STATE_QUERY_KEY } from "../../ai/lib/useAiState.ts";
import { chooseLanguage } from "../../core/lib/language.ts";
import { AiSettings } from "./AiSettings.tsx";
import { Settings } from "./Settings.tsx";

// Decision 9: the AI is set only in the AI service. OrgMe shows its page
// through its own server, and names in Einstellungen what it asks now.

const NO_PROVIDER = {
  local: null,
  cloud: null,
  cloudApps: { orgme: false, emailtodisk: false },
};

function stubApi(states: AiState[]) {
  const answers: Record<string, () => unknown> = {
    "/api/ai/status": () => (states.length > 1 ? states.shift() : states[0]),
    "/api/ai/service/settings": () => NO_PROVIDER,
    "/api/settings": () => ({ meName: "Alex", mcpServers: [] }),
    "/api/subsystems": () => ({ subsystems: [] }),
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const answer = answers[String(input)];
    return answer
      ? Response.json(answer())
      : Response.json({ error: "unknown" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return () => fetchMock.mock.calls.map(([url]) => String(url));
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="settings" element={<Settings />} />
          <Route path="settings/ai" element={<AiSettings />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("KI-Einstellungen", () => {
  it("open from Einstellungen and show the page of the AI service", async () => {
    const called = stubApi([NO_AI_SET_UP]);
    renderAt("/settings");
    fireEvent.click(
      await screen.findByRole("link", { name: "KI-Einstellungen öffnen" }),
    );

    expect(await screen.findAllByRole("combobox")).toHaveLength(2);
    expect(called()).toContain("/api/ai/service/settings");
    fireEvent.click(screen.getByRole("link", { name: "← Einstellungen" }));
    expect(await screen.findByText("KI-Assistent")).toBeTruthy();
  });

  it("follow the language of OrgMe and show no switch of their own", async () => {
    stubApi([NO_AI_SET_UP]);
    renderAt("/settings/ai");
    expect(
      await screen.findByRole("heading", { name: "Lokale KI" }),
    ).toBeTruthy();
    act(() => chooseLanguage("en"));
    expect(screen.getByRole("heading", { name: "Local AI" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Deutsch" })).toBeNull();
  });

  it("say how to start the service, and show its page once it runs", async () => {
    const called = stubApi([AI_NOT_STARTED, NO_AI_SET_UP]);
    renderAt("/settings/ai");
    expect(
      await screen.findByText(/^Der KI-Dienst antwortet nicht\..*make build/),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Erneut prüfen" }));

    expect(await screen.findAllByRole("combobox")).toHaveLength(2);
    expect(called()).toContain("/api/ai/service/settings");
  });

  it("say that the service is still away after a check", async () => {
    stubApi([AI_NOT_STARTED]);
    renderAt("/settings/ai");
    const button = await screen.findByRole("button", { name: "Erneut prüfen" });
    button.focus();
    fireEvent.click(button);

    expect(
      await screen.findByText("Der KI-Dienst ist noch nicht erreichbar."),
    ).toBeTruthy();
    expect(document.activeElement).toBe(button);
  });

  it.each([AI_NOT_STARTED, AI_FAILED])(
    "keep the page of the service while it is away (%o)",
    async (away) => {
      stubApi([NO_AI_SET_UP]);
      const qc = renderAt("/settings/ai");
      const [place] = await screen.findAllByRole("combobox");

      act(() => qc.setQueryData(AI_STATE_QUERY_KEY, away));

      expect(await screen.findByText(/^Der KI-Dienst/)).toBeTruthy();
      expect(screen.getAllByRole("combobox")[0]).toBe(place);
    },
  );
});

describe("Einstellungen → KI-Assistent", () => {
  it.each([
    [LOCAL_AI, "OrgMe fragt Ollama (localhost:11434), Modell llama3."],
    [
      CLOUD_AI,
      "OrgMe fragt Anthropic (api.anthropic.com, außerhalb dieses Rechners), Modell claude-x.",
    ],
  ])("names what OrgMe asks (%o)", async (ai, text) => {
    stubApi([ai]);
    renderAt("/settings");
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it.each([
    LOCAL_AI,
    CLOUD_AI,
    { ...LOCAL_AI, provider: "openai-compat" as const },
  ])("shows the switch for the thinking (%o)", async (ai) => {
    stubApi([ai]);
    renderAt("/settings");
    expect(await screen.findByText("Erweitertes Denken")).toBeTruthy();
  });

  it("has no field for a provider, an address, or a key", async () => {
    stubApi([LOCAL_AI]);
    renderAt("/settings");
    await screen.findByText(/^OrgMe fragt Ollama/);
    expect(screen.queryByLabelText("Anbieter")).toBeNull();
    expect(document.querySelector("input[type=password]")).toBeNull();
  });
});
