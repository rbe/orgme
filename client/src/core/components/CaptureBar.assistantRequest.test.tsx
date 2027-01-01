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
import { LOCAL_AI, NO_AI_SET_UP } from "../../ai/testing/aiStates.ts";

/**
 * The capture bar hands a request to the assistant panel (ADR-0007 decision
 * 10): the marker `ki:` sends at once, a request that the AI read waits for
 * „An Assistent“, and neither saves an entry.
 */

const turns = vi.hoisted(
  () => [] as Array<{ messages: unknown[]; threadId?: string }>,
);

vi.mock("../lib/api.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api.ts")>()),
  streamAgent: (
    body: { messages: unknown[]; threadId?: string },
    onEvent: (e: { type: string; content?: string }) => void,
  ) => {
    turns.push(body);
    onEvent({ type: "token", content: `Antwort ${turns.length}` });
    onEvent({ type: "done" });
    return () => {};
  },
}));

const { CaptureBar } = await import("./CaptureBar.tsx");
const { AssistantPanel } =
  await import("../../ai/components/AssistantPanel.tsx");
const { AssistantPanelProvider } =
  await import("../../ai/lib/assistantPanel.tsx");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  turns.length = 0;
});

function json(body: unknown) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => "application/json" },
    json: async () => body,
  } as unknown as Response;
}

interface Stub {
  /** Whether OrgMe has an AI. */
  ai: boolean;
  /** What `POST /api/entries` answers. */
  entries: unknown;
  /** Whether the assistant thread is stored already. */
  storedThread?: boolean;
}

function renderApp(stub: Stub) {
  const posts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("/api/settings"))
        return json({ meName: "", mcpServers: [] });
      if (url === "/api/ai/status")
        return json(stub.ai ? LOCAL_AI : NO_AI_SET_UP);
      if (url.startsWith("/api/ai/agent/thread/"))
        return json(
          stub.storedThread
            ? {
                exists: true,
                messages: [{ role: "user", content: "Frühere Frage" }],
              }
            : { exists: false },
        );
      if (url.startsWith("/api/entities")) return json([]);
      if (init?.method === "POST" && url.startsWith("/api/entries")) {
        posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return json(stub.entries);
      }
      return json({});
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AssistantPanelProvider>
        <CaptureBar />
        <AssistantPanel />
      </AssistantPanelProvider>
    </QueryClientProvider>,
  );
  const bar = screen.getByPlaceholderText(
    /Was gibt's Neues\?/,
  ) as HTMLTextAreaElement;
  return { bar, posts };
}

async function type(bar: HTMLTextAreaElement, text: string) {
  // The bar reads the provider from the settings before it hands over.
  await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
  fireEvent.change(bar, { target: { value: text } });
  fireEvent.keyDown(bar, { key: "Enter" });
}

describe("CaptureBar hands a request to the assistant", () => {
  it("sends a text with the marker ki: at once, without the marker, and saves no entry", async () => {
    const { bar, posts } = renderApp({ ai: true, entries: {} });
    await new Promise((r) => setTimeout(r, 0));
    await type(bar, "ki: Lade https://example.org/v mit reelbox herunter");

    expect(await screen.findByText("Antwort 1")).toBeTruthy();
    expect(turns[0]).toMatchObject({
      threadId: "assistant",
      messages: [
        {
          role: "user",
          content: "Lade https://example.org/v mit reelbox herunter",
        },
      ],
    });
    expect(posts).toHaveLength(0);
    expect(bar.value).toBe("");
  });

  it("does nothing for the marker alone", async () => {
    const { bar, posts } = renderApp({ ai: true, entries: {} });
    await type(bar, "ki:  ");
    await new Promise((r) => setTimeout(r, 0));
    expect(
      screen.queryByRole("complementary", { name: "Assistent" }),
    ).toBeNull();
    expect(posts).toHaveLength(0);
    expect(turns).toHaveLength(0);
  });

  it("continues a stored assistant thread for the request", async () => {
    const { bar } = renderApp({
      ai: true,
      entries: {},
      storedThread: true,
    });
    await new Promise((r) => setTimeout(r, 0));
    await type(bar, "ki: Was steht heute an?");

    expect(await screen.findByText("Antwort 1")).toBeTruthy();
    expect(screen.getByText("Frühere Frage")).toBeTruthy();
    expect(turns).toHaveLength(1);
  });

  it("opens the panel with its notice and keeps the text when no provider is set", async () => {
    const { bar } = renderApp({ ai: false, entries: {} });
    await new Promise((r) => setTimeout(r, 0));
    await type(bar, "ki: Was steht heute an?");

    expect(
      await screen.findByRole("complementary", { name: "Assistent" }),
    ).toBeTruthy();
    expect(turns).toHaveLength(0);
    expect(bar.value).toBe("ki: Was steht heute an?");
  });

  it("offers the hand-over when the AI reads a request, and sends only after the click", async () => {
    const { bar, posts } = renderApp({
      ai: true,
      entries: { request: true },
    });
    await new Promise((r) => setTimeout(r, 0));
    await type(bar, "Was habe ich im November ausgegeben?");

    expect(await screen.findByText("Als Auftrag erkannt")).toBeTruthy();
    expect(posts[0]).toMatchObject({ classify: true });
    expect(turns).toHaveLength(0);
    expect(bar.value).toBe("Was habe ich im November ausgegeben?");

    fireEvent.click(screen.getByRole("button", { name: "An Assistent" }));
    expect(await screen.findByText("Antwort 1")).toBeTruthy();
    expect(turns[0].messages).toEqual([
      { role: "user", content: "Was habe ich im November ausgegeben?" },
    ]);
    expect(posts).toHaveLength(1);
    expect(bar.value).toBe("");
  });

  it("saves the offered request as a note without the AI on „Als Notiz speichern“", async () => {
    const { bar, posts } = renderApp({
      ai: true,
      entries: { request: true },
    });
    await new Promise((r) => setTimeout(r, 0));
    await type(bar, "Was habe ich im November ausgegeben?");
    await screen.findByText("Als Auftrag erkannt");

    fireEvent.click(
      screen.getByRole("button", { name: "Als Notiz speichern" }),
    );
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]).toMatchObject({
      content: "Was habe ich im November ausgegeben?",
      type: "note",
      classify: false,
    });
    expect(turns).toHaveLength(0);
  });
});
