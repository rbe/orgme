import type { Response } from "express";
import type { AgentStreamEvent } from "./types.ts";

/** Set SSE headers and flush them so the client receives the stream immediately. */
export function initSSE(res: Response): void {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
}

/** Write a single typed event onto an already-initialised SSE response. */
export function writeSSEEvent(res: Response, event: AgentStreamEvent): void {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

type LangGraphStreamEvent = {
  event: string;
  name?: string;
  data?: Record<string, unknown>;
};

// Shape of an AIMessageChunk as seen inside LangGraph streamEvents
interface MessageChunk {
  content?: unknown;
  additional_kwargs?: {
    /** The thinking of the model, when the setting asks for it. */
    reasoning_content?: string;
    [key: string]: unknown;
  };
}

/**
 * Consume a LangGraph `.streamEvents()` async generator and forward events to
 * an Express SSE response.
 *
 * Mapped events:
 *  on_chat_model_stream  → { type: "token" }    (response text)
 *                        → { type: "thinking" }  (reasoning_content of the AI service)
 *  on_tool_start         → { type: "tool_start" }
 *  on_tool_end           → { type: "tool_end" }
 *  (stream end)          → { type: "done" }
 *  (error)               → { type: "error", message: describeError(err) }
 *
 * `describeError` decides what the client reads when the run fails after the
 * stream has started. The error itself is provider or network text that can
 * quote a base URL or an API-key fragment, so the caller logs it and returns
 * copy of its own; this module never forwards it.
 *
 * When the client disconnects before the run ends, the loop stops and closes
 * the stream, and `abort` (if given) is aborted — pass the controller whose
 * signal the run was started with, so a model call in flight stops too
 * (ORGME-AGENT-DISCONNECT). Nothing more is written to the closed response.
 */
export async function streamAgentToSSE(
  stream: AsyncGenerator<LangGraphStreamEvent>,
  res: Response,
  describeError: (err: unknown) => string,
  abort?: AbortController,
): Promise<void> {
  initSSE(res);

  let finalContent = "";
  let clientGone = false;
  res.on("close", () => {
    if (res.writableEnded) return; // our own `res.end()`, not a disconnect
    clientGone = true;
    abort?.abort();
  });

  try {
    for await (const event of stream) {
      // `break` closes the generator, which ends the LangGraph run.
      if (clientGone) break;
      switch (event.event) {
        case "on_chat_model_stream": {
          const chunk = event.data?.chunk as MessageChunk | undefined;

          // The AI service sends the thinking of every provider in
          // reasoning_content, beside the text and not in it.
          const thinking = chunk?.additional_kwargs?.reasoning_content;
          if (thinking) {
            writeSSEEvent(res, { type: "thinking", content: thinking });
            break;
          }

          const token = typeof chunk?.content === "string" ? chunk.content : "";
          if (token) {
            finalContent += token;
            writeSSEEvent(res, { type: "token", content: token });
          }
          break;
        }

        case "on_tool_start":
          writeSSEEvent(res, {
            type: "tool_start",
            tool: event.name ?? "unknown",
            input: (event.data?.input as Record<string, unknown>) ?? {},
          });
          break;

        case "on_tool_end":
          writeSSEEvent(res, {
            type: "tool_end",
            tool: event.name ?? "unknown",
            output: JSON.stringify(event.data?.output ?? ""),
          });
          break;
      }
    }

    if (!clientGone) {
      writeSSEEvent(res, { type: "done", content: finalContent });
    }
  } catch (err) {
    // An abort after a disconnect is expected; nobody is left to tell.
    if (!clientGone) {
      writeSSEEvent(res, { type: "error", message: describeError(err) });
    }
  } finally {
    res.end();
  }
}
