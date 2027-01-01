// id: ADR-0007
// id: ADR-0025
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { MockInstance } from "vitest";
import express from "express";
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { OWNER_ACTION_HEADER, type Tool } from "@rbe/orgme-contract";
import type {
  AgentStreamEvent,
  ConfirmAction,
} from "../../../lib/ai-agent-client/index.ts";
import {
  createAiServiceTools,
  NOT_CONFIRMED,
  sourcesOf,
  TOOL_FAILED,
} from "./aiServiceTools.ts";
import { ACTION_GONE } from "./agentRoutes.ts";
import { startFakeAiService, type FakeAiService } from "./fakeAiService.ts";
import { takePendingAction, waitForOwner } from "./pendingActions.ts";

/**
 * The tools of the AI service in the assistant (ADR-0007 decision 5), through
 * the real route and a fake service: a call that reaches another host waits
 * for the owner inside the answer, and the model then reads the result.
 */

const textInput = (name: string) => ({
  type: "object",
  required: [name],
  properties: { [name]: { type: "string" } },
});

const search: Tool = {
  name: "brave_search",
  description: "Searches the web.",
  input: textInput("query"),
  method: "POST",
  path: "/tools/brave_search",
  kind: "read",
  external: true,
  hosts: ["api.search.brave.com"],
};

const fetchPage: Tool = {
  ...search,
  name: "web_fetch",
  input: textInput("url"),
  path: "/tools/web_fetch",
  hosts: undefined,
};

const memory: Tool = {
  ...search,
  name: "memory_read",
  input: textInput("name"),
  path: "/tools/memory_read",
  external: false,
  hosts: undefined,
};

const ownServer: Tool = {
  ...search,
  name: "wetter_heute",
  description: "[wetter, localhost:9000] Das Wetter.",
  path: "/tools/wetter_heute",
  hosts: undefined,
};

let ai: FakeAiService;
let app: Server;
let base = "";
let dataDir = "";
let store: import("../core/store.ts").Store;
let errorSpy: MockInstance<typeof console.error>;

beforeAll(async () => {
  ai = await startFakeAiService();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-ai-tools-"));
  const { initStore } = await import("../core/store.ts");
  store = initStore(dataDir);
  const { aiRouter } = await import("./routes.ts");
  const { agentRouter } = await import("./agentRoutes.ts");
  const server = express();
  server.use(express.json());
  server.use("/api/ai", aiRouter);
  server.use("/api/ai", agentRouter);
  app = await new Promise((resolve) => {
    const s = server.listen(0, "127.0.0.1", () => resolve(s));
  });
  base = `http://127.0.0.1:${(app.address() as AddressInfo).port}/api/ai`;
});

afterAll(async () => {
  await new Promise<void>((r) => app.close(() => r()));
  await ai.close();
  store.flushPendingSave();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  ai.tools = [search, memory];
  ai.toolCalls = [];
  ai.toolReply = { status: 200, body: { text: "Ergebnis", failed: false } };
  ai.questions = [];
  ai.script = [];
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => errorSpy.mockRestore());

const answerDialog = (id: string, word: "confirm" | "cancel") =>
  fetch(`${base}/actions/${id}/${word}`, { method: "POST" });

/** Asks the assistant, and hands each event to `onEvent` while the answer runs. */
async function ask(
  threadId: string,
  onEvent: (event: AgentStreamEvent) => void = () => {},
  signal?: AbortSignal,
): Promise<AgentStreamEvent[]> {
  const res = await fetch(`${base}/agent`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content: "Frage" }],
      threadId,
    }),
    signal,
  });
  const events: AgentStreamEvent[] = [];
  let rest = "";
  for await (const part of res.body!.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + part).split("\n\n");
    rest = lines.pop()!;
    for (const line of lines) {
      const event = JSON.parse(line.slice("data: ".length)) as AgentStreamEvent;
      events.push(event);
      onEvent(event);
    }
  }
  return events;
}

/** What the model read as the result of its last tool call. */
const toolResult = () =>
  ai.questions
    .at(-1)!
    .body.messages.filter((m) => m.role === "tool")
    .at(-1)?.content;

const offered = () =>
  ai.questions[0]!.body.tools!.map((t) => t.function.name).filter((name) =>
    name.startsWith("ai_"),
  );

const onConfirm = (then: (action: ConfirmAction) => void) =>
  function (event: AgentStreamEvent) {
    if (event.type === "confirm") then(event.action);
  };

describe("a tool of the AI service that reaches another host", () => {
  it("waits for „Ausführen“, and the model reads the result in the same answer", async () => {
    ai.script = [
      { tool: "ai_brave_search", args: { query: "https://a.example/x" } },
      { answer: "Gefunden." },
    ];
    let callsBefore = -1;
    const events = await ask(
      "confirmed",
      onConfirm((action) => {
        callsBefore = ai.toolCalls.length;
        expect(action).toEqual({
          id: expect.any(String),
          inAnswer: true,
          subsystem: "ai",
          tool: "ai_brave_search",
          description: "Searches the web.",
          args: { query: "https://a.example/x" },
          hosts: ["api.search.brave.com"],
        });
        void answerDialog(action.id, "confirm");
      }),
    );

    expect(callsBefore).toBe(0);
    expect(ai.toolCalls).toHaveLength(1);
    expect(ai.toolCalls[0]).toMatchObject({
      path: "/tools/brave_search",
      body: { query: "https://a.example/x" },
    });
    expect(ai.toolCalls[0]!.headers[OWNER_ACTION_HEADER]).toBe("true");
    expect(toolResult()).toBe("Ergebnis");
    expect(events.at(-1)).toEqual({ type: "done", content: "Gefunden." });
  });

  it("is not called after „Abbrechen“, and the answer goes on", async () => {
    ai.script = [{ tool: "ai_brave_search", args: { query: "x" } }];
    const events = await ask(
      "cancelled",
      onConfirm(({ id }) => void answerDialog(id, "cancel")),
    );

    expect(ai.toolCalls).toEqual([]);
    expect(toolResult()).toBe(NOT_CONFIRMED.cancelled);
    expect(events.at(-1)!.type).toBe("done");
  });

  it("ends the running call when the owner stops the answer", async () => {
    ai.script = [{ tool: "ai_brave_search", args: { query: "x" } }];
    ai.toolReply = "hang";
    const gone = ai.clientGone();
    const stop = new AbortController();
    const answer = ask(
      "stopped-later",
      onConfirm(({ id }) => void answerDialog(id, "confirm")),
      stop.signal,
    ).catch(() => "stopped");
    await expect.poll(() => ai.toolCalls.length).toBe(1);

    stop.abort();

    await gone;
    expect(await answer).toBe("stopped");
  });
});

describe("a tool of the AI service on this machine", () => {
  it("runs at once and does not claim an action of the owner", async () => {
    ai.script = [{ tool: "ai_memory_read", args: { name: "garten" } }];
    const events = await ask("memory");

    expect(events.some((e) => e.type === "confirm")).toBe(false);
    expect(ai.toolCalls).toHaveLength(1);
    expect(ai.toolCalls[0]!.headers[OWNER_ACTION_HEADER]).toBeUndefined();
    expect(toolResult()).toBe("Ergebnis");
  });

  it.each([
    [
      { status: 200, body: { text: "Keine Notiz.", failed: true } },
      `${TOOL_FAILED} Keine Notiz.`,
    ],
    [
      { status: 502, body: { error: "no", code: "unreachable" } },
      "Der Server des Werkzeugs antwortet nicht.",
    ],
    [{ status: 500, body: { error: "secret detail" } }, TOOL_FAILED],
  ])("tells the model why it failed (%o)", async (reply, text) => {
    ai.script = [{ tool: "ai_memory_read", args: { name: "garten" } }];
    ai.toolReply = reply;
    const events = await ask(`failed-${text}`);

    expect(toolResult()).toBe(text);
    expect(events.at(-1)!.type).toBe("done");
    const log = JSON.stringify(errorSpy.mock.calls);
    expect(log).not.toMatch(/garten|secret detail/);
    expect(log.includes(`status ${reply.status}`)).toBe(reply.status !== 200);
  });
});

describe("the list of the tools", () => {
  it("has the prefix ai_, so no name is one of OrgMe or of a subsystem", async () => {
    await ask("names");
    expect(offered()).toEqual(["ai_brave_search", "ai_memory_read"]);
  });

  it("gives the model the schema of an MCP server as it is, and leaves the check to the server", async () => {
    const input = {
      $id: "no address",
      id: "own",
      ...textInput("query"),
      properties: { query: { type: "string", pattern: "^[\\w-.]+$" } },
    };
    ai.tools = [{ ...memory, input }];
    ai.script = [{ tool: "ai_memory_read", args: { query: "a-b" } }];
    await ask("schema");

    const { id: _id, ...sent } = input;
    expect(ai.questions[0]!.body.tools).toContainEqual(
      expect.objectContaining({
        function: expect.objectContaining({
          name: "ai_memory_read",
          parameters: expect.objectContaining(sent),
        }),
      }),
    );
    expect(ai.toolCalls[0]!.body).toEqual({ query: "a-b" });
  });

  it("names each source once for the text above the chat", () => {
    expect(
      sourcesOf([fetchPage, memory, { ...memory, name: "memory_write" }]),
    ).toEqual(["web", "memory"]);
    expect(sourcesOf([ownServer])).toEqual(["wetter"]);
  });

  it("goes to the browser as sources, and as null when it does not load", async () => {
    const sources = async () =>
      (await (await fetch(`${base}/tools`)).json()) as unknown;
    expect(await sources()).toEqual({ sources: ["brave", "memory"] });
    ai.tools = null;
    expect(await sources()).toEqual({ sources: [] });
    ai.tools = [{ ...search, path: "nowhere" }];
    expect(await sources()).toEqual({ sources: null });
  });

  it("is empty for a service of an older version, without a log line", async () => {
    ai.tools = null;
    await ask("older");
    expect(offered()).toEqual([]);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("is empty when it breaks the contract, which the log says once", async () => {
    ai.tools = [{ ...search, path: "nowhere" }];
    await ask("broken");
    await ask("broken");
    expect(offered()).toEqual([]);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0])).toContain("gives no tools");
  });
});

describe("the dialog", () => {
  type Invokable = { invoke: (args: unknown) => Promise<unknown> };

  function toolsWith(tools: Tool[]) {
    const shown: ConfirmAction[] = [];
    const expired: ConfirmAction[] = [];
    const stop = new AbortController();
    const made = createAiServiceTools(tools, {
      onConfirm: (action) => shown.push(action),
      onExpired: (action) => expired.push(action),
      signal: stop.signal,
    }) as unknown as Invokable[];
    return { shown, expired, made, stop };
  }

  it("names the address of a web page, and no address in the arguments of another tool", async () => {
    const { shown, made, stop } = toolsWith([fetchPage, ownServer]);
    const page = made[0]!.invoke({ url: "https://a.example/x" });
    await expect.poll(() => shown.length).toBe(1);
    takePendingAction(shown[0]!.id)!();
    await page;
    const weather = made[1]!.invoke({ query: "https://b.example/y" });
    await expect.poll(() => shown.length).toBe(2);
    stop.abort();
    await expect(weather).rejects.toThrow();

    expect(shown.map(({ hosts }) => hosts)).toEqual([["a.example"], []]);
    expect(shown[1]!.description).toContain("[wetter, localhost:9000]");
  });

  it("shows for the second call only after the first has its answer", async () => {
    const { shown, made } = toolsWith([search]);
    const first = made[0]!.invoke({ query: "1" });
    const second = made[0]!.invoke({ query: "2" });
    await expect.poll(() => shown.length).toBe(1);

    await answerDialog(shown[0]!.id, "cancel");
    expect(await first).toBe(NOT_CONFIRMED.cancelled);
    await expect.poll(() => shown.length).toBe(2);
    await answerDialog(shown[1]!.id, "confirm");

    expect(await second).toBe("Ergebnis");
    expect(ai.toolCalls.map(({ body }) => body)).toEqual([{ query: "2" }]);
  });

  it("closes after 10 minutes without an answer, and nothing is sent", async () => {
    vi.useFakeTimers();
    try {
      const { shown, expired, made } = toolsWith([search]);
      const call = made[0]!.invoke({ query: "x" });
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);

      expect(await call).toBe(NOT_CONFIRMED.expired);
      expect(expired).toEqual(shown);
      expect(takePendingAction(shown[0]!.id)).toBeNull();
      expect(ai.toolCalls).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not called when the owner stops the answer, and cannot run later", async () => {
    const { shown, made, stop } = toolsWith([search]);
    const call = made[0]!.invoke({ query: "x" });
    await expect.poll(() => shown.length).toBe(1);

    stop.abort();

    await expect(call).rejects.toThrow();
    expect((await answerDialog(shown[0]!.id, "confirm")).status).toBe(404);
    expect(ai.toolCalls).toEqual([]);
  });

  it("ends its wait when the time passed while the computer slept", async () => {
    const { shown, made } = toolsWith([search]);
    const call = made[0]!.invoke({ query: "x" });
    await expect.poll(() => shown.length).toBe(1);

    // The clock is ahead, and the timer did not run yet.
    const late = Date.now() + 11 * 60 * 1000;
    expect(takePendingAction(shown[0]!.id, late)).toBeNull();

    expect(await call).toBe(NOT_CONFIRMED.expired);
  });

  it("does not show when the answer is stopped already", async () => {
    const show = vi.fn();
    await expect(
      waitForOwner(
        { subsystem: "ai", tool: "t", description: "", args: {}, hosts: [] },
        { onConfirm: show, signal: AbortSignal.abort() },
      ),
    ).rejects.toThrow();
    expect(show).not.toHaveBeenCalled();
  });

  it("says that a call is gone after its answer", async () => {
    const { shown, made } = toolsWith([search]);
    const call = made[0]!.invoke({ query: "x" });
    await expect.poll(() => shown.length).toBe(1);
    await answerDialog(shown[0]!.id, "cancel");
    await call;
    const late = await answerDialog(shown[0]!.id, "confirm");
    expect(await late.json()).toEqual({ error: ACTION_GONE });
  });
});
