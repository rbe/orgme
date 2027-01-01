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
import type { AppSettings } from "../../../../shared/src/journal/journalTypes.ts";
import type { AiState } from "../../../../shared/src/ai/aiTypes.ts";
import {
  AI_FAILED,
  AI_NOT_STARTED,
  CLOUD_AI,
  LOCAL_AI,
  NO_AI_SET_UP,
} from "../testing/aiStates.ts";
import type { AiServiceTools } from "../lib/aiServiceSettings.ts";
import { AssistantPanel } from "./AssistantPanel.tsx";
import { AssistantPanelProvider } from "../lib/assistantPanel.tsx";
import { AI_STATE_QUERY_KEY } from "../lib/useAiState.ts";
import { useAssistantPanel } from "../lib/useAssistantPanel.ts";

// The global assistant panel (ADR-0007, slice 2): it names the receiver and
// the tools of the AI service before the first question, shows no input without an
// AI, closes with „Schließen“ or Escape and returns focus to the
// button that opened it.

const SETTINGS: AppSettings = {
  dataDir: "/data",
  meName: "",
  meId: "",
  aiThinking: false,
  aiCaptureClassify: false,
  aiSubsystemTools: {},
};

const NO_TOOLS: AiServiceTools = {
  webFetch: { apps: [] },
  braveSearch: { apps: [], keySet: false },
  memory: { apps: [], available: true },
  servers: [],
};

const ON = ["orgme"];

function json(body: unknown) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => "application/json" },
    json: async () => body,
  } as unknown as Response;
}

function OpenButton() {
  const { openPanel } = useAssistantPanel();
  return (
    <button type="button" onClick={openPanel}>
      Assistent
    </button>
  );
}

function subsystem(name: string, tools: boolean, state = "started") {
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

function renderApp(
  settings: AppSettings,
  ai: AiState = LOCAL_AI,
  subsystems: ReturnType<typeof subsystem>[] | null = [],
  tools: AiServiceTools | null = NO_TOOLS,
) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/settings") return json(settings);
    if (url === "/api/ai/status") return json(ai);
    if (url === "/api/subsystems" && subsystems) return json({ subsystems });
    if (url === "/api/ai/service/settings/tools" && tools) return json(tools);
    if (url.startsWith("/api/ai/agent/thread/")) return json({ exists: false });
    throw new Error(`unexpected ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AssistantPanelProvider>
        <OpenButton />
        <AssistantPanel />
      </AssistantPanelProvider>
    </QueryClientProvider>,
  );
  /** What the next question for the state brings. */
  const aiBecomes = (next: AiState) =>
    act(() => qc.setQueryData(AI_STATE_QUERY_KEY, next));
  return Object.assign(fetchMock, { aiBecomes });
}

async function openPanel() {
  const button = screen.getByRole("button", { name: "Assistent" });
  button.focus();
  fireEvent.click(button);
  return button;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AssistantPanel", () => {
  it("is closed until opened, then names the receiver and host", async () => {
    renderApp(SETTINGS);
    expect(
      screen.queryByRole("complementary", { name: "Assistent" }),
    ).toBeNull();
    await openPanel();
    expect(
      await screen.findByText(
        "Fragen gehen mit Daten aus Notizen, Aufgaben und Terminen an Ollama (localhost:11434).",
      ),
    ).toBeTruthy();
    expect(
      await screen.findByRole("textbox", { name: "Nachricht" }),
    ).toBeTruthy();
  });

  it('checks the stored thread "assistant" before the first question', async () => {
    const fetchMock = renderApp(SETTINGS);
    await openPanel();
    await screen.findByRole("textbox", { name: "Nachricht" });
    expect(
      fetchMock.mock.calls.some(
        ([u]) => String(u) === "/api/ai/agent/thread/assistant",
      ),
    ).toBe(true);
  });

  it("names each subsystem whose tools are on, and those that are still off", async () => {
    // id: ADR-0025
    renderApp(
      {
        ...SETTINGS,
        aiSubsystemTools: { ernaehrung: true, dashboard: true },
      },
      LOCAL_AI,
      [
        subsystem("ernaehrung", true),
        subsystem("dashboard", false),
        subsystem("reelbox", true),
      ],
    );
    await openPanel();
    expect(
      await screen.findByText(
        "Fragen gehen mit Daten aus Notizen, Aufgaben, Terminen und Ernährung an Ollama (localhost:11434).",
      ),
    ).toBeTruthy();
    expect(
      await screen.findByText(
        /^Noch nicht eingeschaltet: Reelbox\. Einschalten unter Einstellungen/i,
      ),
    ).toBeTruthy();
    expect(
      await screen.findByText(/Termine lesen, dazu Ernährung\.$/),
    ).toBeTruthy();
  });

  it.each(["not-started", "error"])(
    "names a subsystem with its switch on whose last known state is %s",
    async (state) => {
      // id: ADR-0025
      renderApp(
        { ...SETTINGS, aiSubsystemTools: { ernaehrung: true } },
        LOCAL_AI,
        [subsystem("ernaehrung", false, state)],
      );
      await openPanel();
      expect(
        await screen.findByText(/Terminen und Ernährung an Ollama/),
      ).toBeTruthy();
    },
  );

  it("names each subsystem with its switch on while the state of the subsystems is not known", async () => {
    // id: ADR-0025
    renderApp(
      { ...SETTINGS, aiSubsystemTools: { ernaehrung: true, reelbox: false } },
      LOCAL_AI,
      null,
    );
    await openPanel();
    expect(
      await screen.findByText(/Terminen und Ernährung an Ollama/),
    ).toBeTruthy();
  });

  const toolsLine = /^Weitere Werkzeuge, denen der Assistent/;

  it("names each tool of the AI service that is on, and says that it asks first", async () => {
    renderApp(SETTINGS, LOCAL_AI, [], {
      webFetch: { apps: ON },
      braveSearch: { apps: ON, keySet: true },
      memory: { apps: ON, available: true },
      servers: [
        { name: "wetter", apps: ON, tools: [{}] },
        { name: "aus", apps: [], tools: [{}] },
        { name: "leer", apps: ON, tools: null },
      ],
    });
    await openPanel();
    expect((await screen.findByText(toolsLine)).textContent).toBe(
      "Weitere Werkzeuge, denen der Assistent diese Daten geben kann: Webseite lesen, Brave Search, Gedächtnis und wetter. Bevor etwas ins Internet oder an einen MCP-Server geht, fragt er.",
    );
  });

  it("does not speak of a question when only the memory is on", async () => {
    renderApp(SETTINGS, LOCAL_AI, [], {
      ...NO_TOOLS,
      memory: { apps: ON, available: true },
    });
    await openPanel();
    expect((await screen.findByText(toolsLine)).textContent).toMatch(
      /Gedächtnis\.$/,
    );
  });

  it("names no tool that is on and cannot work", async () => {
    renderApp(SETTINGS, LOCAL_AI, [], {
      ...NO_TOOLS,
      braveSearch: { apps: ON, keySet: false },
      memory: { apps: ON, available: false },
    });
    await openPanel();
    await screen.findByRole("textbox", { name: "Nachricht" });
    expect(screen.queryByText(toolsLine)).toBeNull();
  });

  it("says so when the list of the tools does not load, and the chat works", async () => {
    renderApp(SETTINGS, LOCAL_AI, [], null);
    await openPanel();
    expect(
      await screen.findByText(/^Die Liste der weiteren Werkzeuge/),
    ).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Nachricht" })).toBeTruthy();
  });

  it("names a host outside this machine as such", async () => {
    renderApp(SETTINGS, CLOUD_AI);
    await openPanel();
    expect(
      await screen.findByText(
        /an Anthropic \(api\.anthropic\.com, außerhalb dieses Rechners\)\.$/,
      ),
    ).toBeTruthy();
  });

  it.each([
    [NO_AI_SET_UP, /^Für OrgMe ist keine KI eingerichtet\./],
    [AI_NOT_STARTED, /^Der KI-Dienst antwortet nicht\./],
    [AI_FAILED, /^Der KI-Dienst läuft, aber er meldet einen Fehler\./],
  ])("without an AI says why and shows no input (%o)", async (ai, text) => {
    renderApp(SETTINGS, ai);
    await openPanel();
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(/^Fragen gehen mit/)).toBeNull();
  });

  it("keeps the chat and its text while the AI service is away", async () => {
    const { aiBecomes } = renderApp(SETTINGS);
    await openPanel();
    const box = await screen.findByRole("textbox", { name: "Nachricht" });
    fireEvent.change(box, { target: { value: "Halb getippt" } });

    aiBecomes(AI_NOT_STARTED);

    expect(await screen.findByText(/^Der KI-Dienst antwortet/)).toBeTruthy();
    const same = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "Nachricht",
    });
    expect(same).toBe(box);
    expect(same.value).toBe("Halb getippt");
  });

  it("closes with „Schließen“ and returns focus to the button", async () => {
    renderApp(SETTINGS);
    const button = await openPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Schließen" }));
    expect(
      screen.queryByRole("complementary", { name: "Assistent" }),
    ).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("closes with Escape and returns focus to the button", async () => {
    renderApp(SETTINGS);
    const button = await openPanel();
    const panel = await screen.findByRole("complementary", {
      name: "Assistent",
    });
    fireEvent.keyDown(panel, { key: "Escape" });
    expect(
      screen.queryByRole("complementary", { name: "Assistent" }),
    ).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});
