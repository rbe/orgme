// id: ADR-0007
// id: ADR-0025
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { OWNER_ACTION_HEADER } from "@rbe/orgme-contract";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  startFakeAiService,
  type FakeAiService,
} from "../server/src/ai/fakeAiService.ts";

/**
 * The agent asks the AI service (ADR-0007 decision 3): the tools, the thinking,
 * the stream, and the stop pass between the two.
 */

let ai: FakeAiService;
let app: Server;
let base = "";
let dataDir = "";
let store: import("../server/src/core/store.ts").Store;

interface AgentEvent {
  type: string;
  content?: string;
}

function send(content: string, threadId: string, signal?: AbortSignal) {
  return fetch(`${base}/api/ai/agent`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content }], threadId }),
    signal,
  });
}

async function ask(content: string, threadId = `t-${Math.random()}`) {
  const text = await (await send(content, threadId)).text();
  return text
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as AgentEvent);
}

beforeAll(async () => {
  ai = await startFakeAiService();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-ai-agent-"));
  const { initStore } = await import("../server/src/core/store.ts");
  store = initStore(dataDir);
  const { agentRouter } = await import("../server/src/ai/agentRoutes.ts");
  const server = express();
  server.use(express.json());
  server.use("/api/ai", agentRouter);
  app = http.createServer(server);
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((r) => app.close(() => r()));
  await ai.close();
  store.flushPendingSave();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  ai.questions = [];
  ai.script = [];
  store.setSetting("aiThinking", "false");
});

describe("an agent turn through the AI service", () => {
  it("offers the assistant tools and streams the answer", async () => {
    ai.script = [{ answer: "Hallo." }];

    const events = await ask("Hallo");

    expect(events).toEqual([
      { type: "token", content: "Hallo." },
      { type: "done", content: "Hallo." },
    ]);
    expect(ai.questions).toHaveLength(1);
    const [{ body, headers }] = ai.questions;
    expect(body.stream).toBe(true);
    expect(headers[OWNER_ACTION_HEADER]).toBe("true");
    expect(body.tools?.map((t) => t.function.name).sort()).toEqual(TOOLS);
  });

  it("runs a tool the model calls and sends the result back", async () => {
    ai.script = [
      { tool: "list_entities", args: {} },
      { answer: "Keine Personen." },
    ];

    const events = await ask("Wen kenne ich?");

    expect(events.map((e) => e.type)).toEqual([
      "tool_start",
      "tool_end",
      "token",
      "done",
    ]);
    const roles = ai.questions[1].body.messages.map((m) => m.role);
    expect(roles).toEqual(["system", "user", "assistant", "tool"]);
  });

  it("asks for the thinking only with the switch on, and shows it apart", async () => {
    ai.script = [{ answer: "Ja.", thinking: "Hm." }];
    await ask("Denk nach");
    expect(ai.questions[0].body).not.toHaveProperty("think");

    store.setSetting("aiThinking", "true");
    ai.script = [{ answer: "Ja.", thinking: "Hm." }];
    const events = await ask("Denk nach");

    expect(ai.questions[1].body.think).toBe(true);
    expect(events).toEqual([
      { type: "thinking", content: "Hm." },
      { type: "token", content: "Ja." },
      { type: "done", content: "Ja." },
    ]);
  });

  it("ends the request to the service when the owner stops the answer", async () => {
    ai.script = [{ answer: "Ich", thenHang: true }];
    const gone = ai.clientGone();
    const stop = new AbortController();

    const res = await send("Erzähl", "stop", stop.signal);
    await res.body!.getReader().read();
    stop.abort();

    await gone;
  });

  it("asks no model when the owner stops before the run starts", async () => {
    let release = (_status: number) => {};
    const asked = new Promise<void>((statusAsked) => {
      ai.beforeStatus = () => {
        statusAsked();
        return new Promise<number>((resolve) => (release = resolve));
      };
    });
    const stop = new AbortController();
    const stopped = send("Zu früh", "early", stop.signal).catch(() => null);
    await asked;
    stop.abort();
    await stopped;
    await wait(50); // the server sees the closed connection
    ai.beforeStatus = null;
    release(200);

    await ask("Danach");

    const sent = ai.questions.flatMap((q) =>
      q.body.messages.map((m) => m.content),
    );
    expect(sent).toContain("Danach");
    expect(sent).not.toContain("Zu früh");
  });

  it("sends a text in place of an image that a tool returned", async () => {
    const { PART_LEFT_OUT } =
      await import("../lib/ai-agent-client/textOnly.ts");
    const { buildReactAgent } =
      await import("../lib/ai-agent-client/graphs/react-agent.ts");
    const { agentConnection } = await import("../server/src/ai/aiService.ts");
    const { agent } = await buildReactAgent({
      connection: agentConnection(false),
      checkpointPath: path.join(dataDir, ".agent-threads"),
    });
    const call = { id: "call_1", name: "screenshot", args: {} };
    await agent.updateState(
      { configurable: { thread_id: "image" } },
      {
        messages: [
          new HumanMessage("Zeig den Schirm"),
          new AIMessage({ content: "", tool_calls: [call] }),
          new ToolMessage({
            tool_call_id: call.id,
            content: [
              { type: "text", text: "1 Fenster" },
              {
                type: "image_url",
                image_url: { url: "data:image/png;base64,AA" },
              },
            ],
          }),
          new AIMessage("Da."),
        ],
      },
      "agent",
    );

    await ask("Und?", "image");

    const result = ai.questions[0].body.messages.find((m) => m.role === "tool");
    expect(result).toMatchObject({
      tool_call_id: call.id,
      content: `1 Fenster\n${PART_LEFT_OUT}`,
    });
  });

  it("continues a thread that an earlier version stored with Anthropic", async () => {
    const { buildReactAgent } =
      await import("../lib/ai-agent-client/graphs/react-agent.ts");
    const { agentConnection } = await import("../server/src/ai/aiService.ts");
    const { agent } = await buildReactAgent({
      connection: agentConnection(false),
      checkpointPath: path.join(dataDir, ".agent-threads"),
    });
    const call = { id: "toolu_1", name: "list_tasks", args: {} };
    await agent.updateState(
      { configurable: { thread_id: "old" } },
      {
        messages: [
          new HumanMessage("Was steht an?"),
          new AIMessage({
            content: [
              { type: "text", text: "Ich sehe nach." },
              { type: "tool_use", id: call.id, name: call.name, input: {} },
            ],
            tool_calls: [call],
          }),
          new ToolMessage({ tool_call_id: call.id, content: "[]" }),
          new AIMessage("Nichts."),
        ],
      },
      "agent",
    );

    const events = await ask("Und morgen?", "old");

    expect(events.at(-1)?.type).toBe("done");
    const types = ai.questions[0].body.messages
      .flatMap((m) => m.content as unknown)
      .map((part) => (part as { type?: string } | null)?.type)
      .filter(Boolean);
    // The service refuses a part that is not a text.
    expect(new Set(types)).toEqual(new Set(["text"]));
  });
});

const TOOLS = [
  "get_entry",
  "get_recent_entries",
  "list_entities",
  "list_events",
  "list_tasks",
  "search_entries",
];
