import { Router } from "express";
import path from "path";
import { getSettings } from "../settings/settings.ts";
import { AI_FAILURE_TEXT } from "./aiFailureText.ts";
import { stopOnDisconnect } from "./stopOnDisconnect.ts";
import { agentConnection, aiState } from "./aiService.ts";
import { aiFailureAnswer } from "./complete.ts";
import { buildReactAgent } from "../../../lib/ai-agent-client/graphs/react-agent.ts";
import {
  streamAgentToSSE,
  writeSSEEvent,
} from "../../../lib/ai-agent-client/streaming.ts";
import { enabledSubsystemTools } from "../subsystems/subsystemTools.ts";
import { createSubsystemAiTools } from "./subsystemAiTools.ts";
import { takePendingAction } from "./pendingActions.ts";
import { createMCPClient } from "../../../lib/ai-agent-client/mcp.ts";
import { createAssistantTools } from "./assistantTools.ts";
import { enabledInvoiceTools } from "../invoices/aiTools.ts";
import { buildAssistantSystemPrompt } from "./assistantPrompt.ts";
import { isGraphRecursionError } from "../../../lib/ai-agent-client/graphRecursion.ts";
import { getNodeRuntime } from "../core/nodeRuntime.ts";
import { createCheckpointer } from "../../../lib/ai-agent-client/checkpointer.ts";
import { threadTranscript } from "./threadTranscript.ts";
import { stoppedToolAnswers } from "./stoppedToolCalls.ts";
import type { BaseMessage } from "@langchain/core/messages";
import type {
  AIMessage,
  MCPServerConfig,
} from "../../../lib/ai-agent-client/index.ts";
import type { MCPNodeRuntime } from "../../../lib/ai-agent-client/mcp.ts";

export const agentRouter = Router();

// ── MCP connection cache ───────────────────────────────────────────────────────
// Keep MCP server connections alive across requests so we don't re-spawn npx
// on every message. Reconnect only when the enabled server list changes.

interface MCPCache {
  tools: Awaited<ReturnType<typeof createMCPClient>>["tools"];
  cleanup: () => Promise<void>;
  /** JSON snapshot of the server list used to detect changes */
  key: string;
}

let mcpCache: MCPCache | null = null;

async function getMCPTools(
  servers: MCPServerConfig[],
  nodeRuntime: MCPNodeRuntime,
): Promise<{
  tools: MCPCache["tools"];
  cleanup: null; // caller doesn't need to clean up — cache owns lifetime
}> {
  const key = JSON.stringify(servers);

  if (mcpCache && mcpCache.key === key) {
    return { tools: mcpCache.tools, cleanup: null };
  }

  // Config changed (or first call) — tear down old connections and reconnect
  if (mcpCache) {
    await mcpCache.cleanup().catch(() => {});
    mcpCache = null;
  }

  if (servers.length === 0) {
    return { tools: [], cleanup: null };
  }

  const { tools, cleanup } = await createMCPClient(servers, nodeRuntime);
  mcpCache = { tools, cleanup, key };
  return { tools, cleanup: null };
}

/** Call this on graceful shutdown so MCP processes don't linger. */
export async function closeMCPCache() {
  if (mcpCache) {
    await mcpCache.cleanup().catch(() => {});
    mcpCache = null;
  }
}

// ── Thread checkpoint endpoints ───────────────────────────────────────────────

/** The process-wide checkpointer `buildReactAgent` uses for the same file. */
function getCheckpointer() {
  return createCheckpointer(checkpointPath());
}

function checkpointPath(): string {
  // One JSON file per thread (ORGME-SEA-AGENT-THREADS).
  return path.join(getSettings().dataDir, ".agent-threads");
}

// GET /api/ai/agent/thread/:threadId — check if a checkpoint exists, and
// return its transcript so a continued conversation shows its earlier turns
// (ORGME-AGENT-RESUME-HISTORY). No thread answers `{ exists: false, messages: [] }`.
//
// Both checkpoint handlers keep English 5xx copy on purpose: `AgentChat.tsx`
// calls them outside `useMutation` and swallows the rejection at the only call
// site (`.catch(() => setCheckpoint("ready"))` / `catch { /* proceed anyway */ }`),
// so neither body can reach a user. They stay generic either way, per the
// global error handler's 5xx contract.
agentRouter.get("/agent/thread/:threadId", async (req, res) => {
  try {
    const cp = getCheckpointer();
    const tuple = await cp.getTuple({
      configurable: { thread_id: req.params.threadId },
    });
    const stored = tuple?.checkpoint.channel_values.messages;
    return res.json({
      exists: tuple !== undefined,
      messages: Array.isArray(stored)
        ? threadTranscript(stored as BaseMessage[])
        : [],
    });
  } catch (err) {
    console.error("[agent] checkpoint check error:", err);
    return res.status(500).json({ error: "Failed to check checkpoint" });
  }
});

// DELETE /api/ai/agent/thread/:threadId — delete a checkpoint
agentRouter.delete("/agent/thread/:threadId", async (req, res) => {
  try {
    const cp = getCheckpointer();
    await cp.deleteThread(req.params.threadId);
    return res.json({ ok: true });
  } catch (err) {
    console.error("[agent] checkpoint delete error:", err);
    return res.status(500).json({ error: "Failed to delete checkpoint" });
  }
});

/** The answer to a confirmation of a call that is unknown, already done, or expired. */
export const ACTION_GONE =
  "Diese Aktion gibt es nicht mehr: Sie ist erledigt, abgebrochen oder nach 10 Minuten abgelaufen. Bitte den Assistenten erneut fragen.";

// POST /api/ai/actions/:id/confirm — the owner's „Ausführen“ in the dialog of
// a tool that reaches the internet (ADR-0025 decision 12, W-39). Runs the
// stored call once and answers `{ ok, text }`; `ok` is false when the
// subsystem answered 400 or more. An unknown id answers 404.
agentRouter.post("/actions/:id/confirm", async (req, res) => {
  const run = takePendingAction(req.params.id);
  if (!run) return res.status(404).json({ error: ACTION_GONE });
  const answer = await run();
  return res.json({ ok: answer.status < 400, text: answer.text });
});

// POST /api/ai/actions/:id/cancel — „Abbrechen“: drops the stored call; nothing is sent.
agentRouter.post("/actions/:id/cancel", (req, res) => {
  takePendingAction(req.params.id);
  return res.status(204).end();
});

/** Tool rounds per turn before the run stops (ADR-0007 decision 3). */
export const AGENT_MAX_ITERATIONS = 10;

export const AGENT_TOO_MANY_STEPS = `Der Agent hat nach ${AGENT_MAX_ITERATIONS} Werkzeug-Schritten ohne Antwort aufgehört — bitte die Frage enger stellen`;

/** Shown for a body that still carries the removed `toolset` field. */
export const AGENT_TOOLSET_REMOVED =
  "Das Feld toolset gibt es nicht mehr — der Assistent hat immer alle Werkzeuge";

// POST /api/ai/agent
// Body: { messages: AIMessage[], threadId?: string, systemPrompt?: string }
// `messages` is the new turn only: the thread's checkpoint holds the
// conversation and appends what arrives, so a client that sends its whole
// transcript stores every earlier turn again (ORGME-AGENT-HISTORY).
// Every turn gets the assistant's tools and the enabled MCP tools. `systemPrompt`
// is the client's context (the note being edited); the server's base prompt
// comes first. A body with `toolset` is refused (ADR-0007 decision 8).
// Response: SSE stream of AgentStreamEvent
agentRouter.post("/agent", async (req, res) => {
  // The first statement: a stop can come before the run starts, while OrgMe
  // still asks the AI service and the subsystems (ADR-0007 decision 11).
  const abort = stopOnDisconnect(res);
  const { messages } = req.body as { messages: AIMessage[] };
  const body = req.body as { threadId?: unknown; systemPrompt?: unknown };

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({
      error: "Keine Nachricht übermittelt — bitte eine Frage eingeben",
    });
  }

  // Before settings, MCP and the AI: a refused turn reaches none of them.
  if (Object.hasOwn(req.body as object, "toolset"))
    return res.status(400).json({ error: AGENT_TOOLSET_REMOVED });
  const threadId =
    typeof body.threadId === "string" ? body.threadId : "default";
  const systemPrompt = buildAssistantSystemPrompt(
    typeof body.systemPrompt === "string" ? body.systemPrompt : undefined,
  );

  const settings = getSettings();

  // `AgentChat` prints whatever body comes back into the transcript, so these
  // answers are German and name what helps. The copy is the one of
  // `POST /api/ai/complete`, so both AI surfaces say the same thing.
  const { state } = await aiState();
  if (state !== "ready") {
    return res
      .status(state === "not-set-up" ? 422 : 502)
      .json({ error: AI_FAILURE_TEXT[state === "failed" ? "other" : state] });
  }

  try {
    const items = await enabledSubsystemTools(
      settings.dataDir,
      settings.aiSubsystemTools,
    );
    const subsystemTools = createSubsystemAiTools(settings.dataDir, items, {
      onConfirm: (action) => writeSSEEvent(res, { type: "confirm", action }),
    });
    const tools = [
      ...createAssistantTools(),
      ...enabledInvoiceTools(settings.dataDir, items),
      ...subsystemTools,
      ...(
        await getMCPTools(
          settings.mcpServers.filter((s) => s.enabled),
          getNodeRuntime(settings.dataDir),
        )
      ).tools,
    ];

    const { agent, recursionLimit } = await buildReactAgent({
      connection: agentConnection(settings.aiThinking),
      systemPrompt,
      checkpointPath: checkpointPath(),
      maxIterations: AGENT_MAX_ITERATIONS,
      additionalTools: tools,
      // mcpServers omitted — we manage connections ourselves via getMCPTools()
    });

    // A stop can leave the last answer's tool calls without results; a
    // provider refuses that thread, so they come first (ADR-0007 decision 11).
    const stored = await agent.getState({
      configurable: { thread_id: threadId },
    });
    const unanswered = stoppedToolAnswers(
      (stored.values as { messages?: BaseMessage[] }).messages ?? [],
    );

    // Nobody waits for an answer any more, so the model gets no question.
    if (abort.signal.aborted) return;
    // From here `abort` also stops the model call in flight when the browser
    // disconnects (ORGME-AGENT-DISCONNECT).
    const stream = agent.streamEvents(
      {
        messages: [
          ...unanswered,
          ...messages.map((m) => ({ role: m.role, content: m.content })),
        ],
      },
      {
        version: "v2",
        configurable: { thread_id: threadId },
        recursionLimit,
        signal: abort.signal,
      },
    );

    // The AI is first asked inside the stream, so its failures land
    // here rather than in the catch below, and `AgentChat` prints the event's
    // message into the transcript (ORGME-AI-ERROR-PASSTHROUGH).
    await streamAgentToSSE(
      stream,
      res,
      (err) => {
        if (isGraphRecursionError(err)) return AGENT_TOO_MANY_STEPS;
        return aiFailureAnswer(err).message;
      },
      abort,
    );
  } catch (err: unknown) {
    // Before the stream starts, the failure may come from an MCP server or the
    // checkpointer rather than the provider, so it is not classified. Its text
    // can still carry a base URL or a key fragment — logged, never returned
    // (`/r-privacy`, ADR-0004).
    console.error("[agent] error:", err);
    if (!res.headersSent) {
      return res.status(502).json({ error: AI_FAILURE_TEXT.other });
    }
  }
});
