// id: ADR-0007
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
import type { AiState } from "../../../../shared/src/ai/aiTypes.ts";
import { CLOUD_AI, LOCAL_AI } from "../testing/aiStates.ts";
import { ModelChoice } from "./ModelChoice.tsx";

// Decision 9: the owner chooses the model in Einstellungen → KI-Assistent, and
// the AI service stores it. ADR-0025 decision 12: an external host gets a
// request only after a press on a button.

const LOCAL = {
  provider: "ollama",
  baseUrl: "http://localhost:11434",
  model: "llama3",
  apiKeySet: false,
};
const CLOUD = {
  provider: "anthropic",
  baseUrl: "https://api.anthropic.com",
  model: "claude-x",
  apiKeySet: true,
};
const draftOf = ({ provider, baseUrl, model }: typeof LOCAL) => ({
  provider,
  baseUrl,
  model,
});

function renderChoice(ai: AiState, { models = 200, put = 200 } = {}) {
  const stored = {
    local: LOCAL,
    cloud: CLOUD,
    cloudApps: { orgme: ai.external, emailtodisk: false },
  };
  const calls: { call: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const call = `${init?.method} ${String(input).replace("/api/ai/service", "")}`;
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ call, body });
      if (call === "POST /settings/models")
        return Response.json(
          { models: ["other", ai.model] },
          { status: models },
        );
      return Response.json(stored, {
        status: call === "PUT /settings" ? put : 200,
      });
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ModelChoice ai={ai} />
    </QueryClientProvider>,
  );
  const bodiesOf = (call: string) =>
    calls.filter((c) => c.call === call).map((c) => c.body);
  return { calls, bodiesOf };
}

const box = () => screen.getByLabelText<HTMLSelectElement>("Modell");
const ready = () => waitFor(() => expect(box().disabled).toBe(false));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ModelChoice", () => {
  it("offers the models of the local provider and stores the choice", async () => {
    const { bodiesOf } = renderChoice(LOCAL_AI);
    await ready();
    expect(bodiesOf("POST /settings/models")).toEqual([
      { place: "local", provider: "ollama", baseUrl: LOCAL.baseUrl },
    ]);
    expect(box().value).toBe("llama3");

    fireEvent.change(box(), { target: { value: "other" } });

    await waitFor(() => expect(bodiesOf("PUT /settings")).toHaveLength(1));
    // No key in the body: the service keeps the one it has.
    expect(bodiesOf("PUT /settings")[0]).toEqual({
      local: { ...draftOf(LOCAL), model: "other" },
      cloud: draftOf(CLOUD),
      cloudApps: { orgme: false, emailtodisk: false },
    });
  });

  it("asks an external host only after a press on the button", async () => {
    const { calls, bodiesOf } = renderChoice(CLOUD_AI);
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toEqual([]);
    expect(box().value).toBe("claude-x");

    fireEvent.click(
      screen.getByRole("button", {
        name: "Modelle von api.anthropic.com laden",
      }),
    );
    await ready();
    fireEvent.change(box(), { target: { value: "other" } });

    await waitFor(() => expect(bodiesOf("PUT /settings")).toHaveLength(1));
    expect(bodiesOf("PUT /settings")[0]).toMatchObject({
      local: draftOf(LOCAL),
      cloud: { model: "other" },
    });
  });

  it("says that the models did not load, and keeps the model", async () => {
    renderChoice(LOCAL_AI, { models: 502 });
    expect(
      await screen.findByText(/^Die Modelle konnten nicht geladen werden/),
    ).toBeTruthy();
    expect(box().value).toBe("llama3");
  });

  it("says that the choice was not stored", async () => {
    renderChoice(LOCAL_AI, { put: 500 });
    await ready();
    fireEvent.change(box(), { target: { value: "other" } });
    expect(
      await screen.findByText(/^Das Modell wurde nicht gespeichert/),
    ).toBeTruthy();
    expect(box().value).toBe("llama3");
  });
});
