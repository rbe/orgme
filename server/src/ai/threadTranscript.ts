import type { BaseMessage } from "@langchain/core/messages";

/** One tool call of an earlier turn, as `AgentChat` shows it. */
export interface TranscriptToolCall {
  tool: string;
  input: Record<string, unknown>;
  output?: string;
}

/**
 * One message of a stored thread, in the shape `AgentChat` renders: a user
 * question, or one assistant answer with the tool calls of that turn.
 */
export interface TranscriptMessage {
  role: "user" | "assistant";
  content: string;
  toolCalls?: TranscriptToolCall[];
}

/** `AgentChat` shows the first 400 characters of a tool result. */
export const TRANSCRIPT_TOOL_OUTPUT_LIMIT = 400;

/**
 * The transcript of a stored thread (ORGME-AGENT-RESUME-HISTORY). The
 * checkpoint holds one human message per question, then the model's messages
 * and the tool results of that turn; this folds each turn's model and tool
 * messages into one assistant message. Thinking blocks are not stored, so
 * none come back.
 */
export function threadTranscript(messages: BaseMessage[]): TranscriptMessage[] {
  const out: TranscriptMessage[] = [];
  const callsById = new Map<string, TranscriptToolCall>();
  for (const msg of messages) {
    const type = msg.getType();
    if (type === "human") {
      out.push({ role: "user", content: messageText(msg) });
      continue;
    }
    if (type !== "ai" && type !== "tool") continue;
    let answer = out.at(-1);
    if (answer?.role !== "assistant") {
      answer = { role: "assistant", content: "", toolCalls: [] };
      out.push(answer);
    }
    if (type === "tool") {
      const id = (msg as { tool_call_id?: string }).tool_call_id ?? "";
      const call = callsById.get(id);
      if (call)
        call.output = messageText(msg).slice(0, TRANSCRIPT_TOOL_OUTPUT_LIMIT);
      continue;
    }
    const calls =
      (
        msg as {
          tool_calls?: {
            id?: string;
            name: string;
            args: Record<string, unknown>;
          }[];
        }
      ).tool_calls ?? [];
    for (const tc of calls) {
      const call: TranscriptToolCall = { tool: tc.name, input: tc.args ?? {} };
      answer.toolCalls!.push(call);
      if (tc.id) callsById.set(tc.id, call);
    }
    // The answer is the last model text of the turn; text before a tool
    // call is the model's reasoning, which the live chat does not show as
    // the answer either.
    const text = messageText(msg);
    if (text && calls.length === 0) answer.content = text;
  }
  return out.map(({ toolCalls, ...m }) =>
    toolCalls?.length ? { ...m, toolCalls } : m,
  );
}

/** The text of a message whose content may be a list of parts. */
function messageText(msg: BaseMessage): string {
  const content = msg.content as unknown;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part: { type?: string; text?: string }) =>
      part?.type === "text" && typeof part.text === "string" ? part.text : "",
    )
    .join("");
}
