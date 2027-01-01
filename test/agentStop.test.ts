// id: ADR-0007
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import {
  startFakeAiService,
  type FakeAiService,
} from "../server/src/ai/fakeAiService.ts";

/**
 * The turn after a stop (ADR-0007 decision 11). A stop during a tool step
 * leaves the checkpoint with a tool call and no result. The test writes that
 * state into the thread, asks the next question, and reads what the AI service
 * received.
 */

let ai: FakeAiService;
let app: Server;
let base = "";
let dataDir = "";
let store: import("../server/src/core/store.ts").Store;

async function listen(server: Server): Promise<number> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  return (server.address() as AddressInfo).port;
}

beforeAll(async () => {
  ai = await startFakeAiService();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-agent-stop-"));
  const { initStore } = await import("../server/src/core/store.ts");
  store = initStore(dataDir);

  const { agentRouter } = await import("../server/src/ai/agentRoutes.ts");
  const server = express();
  server.use(express.json());
  server.use("/api/ai", agentRouter);
  app = http.createServer(server);
  base = `http://127.0.0.1:${await listen(app)}`;
});

afterAll(async () => {
  await new Promise<void>((r) => app.close(() => r()));
  await ai.close();
  store.flushPendingSave();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** Writes the state that a stop during a tool step leaves behind. */
async function stopDuringToolStep(threadId: string) {
  const { buildReactAgent } =
    await import("../lib/ai-agent-client/graphs/react-agent.ts");
  const { agentConnection } = await import("../server/src/ai/aiService.ts");
  const { agent } = await buildReactAgent({
    connection: agentConnection(false),
    checkpointPath: path.join(dataDir, ".agent-threads"),
  });
  await agent.updateState(
    { configurable: { thread_id: threadId } },
    {
      messages: [
        new HumanMessage("Was steht an?"),
        new AIMessage({
          content: "",
          tool_calls: [{ id: "call_stopped", name: "list_tasks", args: {} }],
        }),
      ],
    },
    "agent",
  );
}

describe("the turn after a stop during a tool step", () => {
  it("sends a result for the cut-off tool call before the new question", async () => {
    const { TOOL_CALL_STOPPED } =
      await import("../server/src/ai/stoppedToolCalls.ts");
    await stopDuringToolStep("stopped-thread");

    const res = await fetch(`${base}/api/ai/agent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: "Und morgen?" }],
        threadId: "stopped-thread",
      }),
    });
    const events = (await res.text())
      .split("\n")
      .filter((l) => l.startsWith("data: "))
      .map((l) => JSON.parse(l.slice(6)) as { type: string });

    expect(events.at(-1)?.type).toBe("done");
    expect(ai.questions).toHaveLength(1);
    const sent = ai.questions[0].body.messages.filter(
      (m) => m.role !== "system",
    );
    expect(sent.map((m) => m.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "user",
    ]);
    expect(sent[2]).toMatchObject({
      tool_call_id: "call_stopped",
      content: TOOL_CALL_STOPPED,
    });
  });
});
