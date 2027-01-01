// id: ADR-0007
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AiState } from "../../../../shared/src/ai/aiTypes.ts";
import { AI_NOT_STARTED, CLOUD_AI } from "../testing/aiStates.ts";
import { NoteAgentChat } from "./NoteAgentChat.tsx";

// Decision 6: every control that sends to the AI names the provider and host.

function renderChat(ai: AiState) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const answers: Record<string, unknown> = {
        "/api/ai/status": ai,
        "/api/settings": { aiSubsystemTools: { ernaehrung: true } },
        "/api/subsystems": { subsystems: [] },
        "/api/ai/service/settings/tools": {
          webFetch: { apps: ["orgme"] },
          braveSearch: { apps: [], keySet: false },
          memory: { apps: [], available: true },
          servers: [],
        },
      };
      return Response.json(answers[String(input)] ?? { exists: false });
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NoteAgentChat entryId="n1" entryType="note" />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the chat about an entry", () => {
  it.each([
    [
      CLOUD_AI,
      /Terminen und Ernährung an Anthropic \(api\.anthropic\.com, außerhalb dieses Rechners\)\.$/,
    ],
    [AI_NOT_STARTED, /^Der KI-Dienst antwortet nicht\./],
  ])("says who receives the questions (%o)", async (ai, text) => {
    renderChat(ai);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.getByLabelText("Nachricht")).toBeTruthy();
  });

  it("names the tools of the AI service that are on", async () => {
    renderChat(CLOUD_AI);
    expect(
      await screen.findByText(/geben kann: Webseite lesen\./),
    ).toBeTruthy();
  });
});
