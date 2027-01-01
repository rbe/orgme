import { ToolMessage, type BaseMessage } from "@langchain/core/messages";

/** The result the model gets for a tool call that the owner's stop cut off. */
export const TOOL_CALL_STOPPED =
  "Der Nutzer hat die Antwort gestoppt, bevor dieses Werkzeug ein Ergebnis hatte.";

/**
 * The tool results that the last answer of a thread still lacks. A stop
 * (ADR-0007 decision 11) can end a run after the model asked for tools and
 * before they answered; a provider refuses such a thread. The next turn
 * sends these results first.
 */
export function stoppedToolAnswers(messages: BaseMessage[]): ToolMessage[] {
  let lastAnswer = messages.length - 1;
  while (lastAnswer >= 0 && messages[lastAnswer]!.getType() !== "ai")
    lastAnswer--;
  if (lastAnswer < 0) return [];
  const calls =
    (messages[lastAnswer] as { tool_calls?: { id?: string }[] }).tool_calls ??
    [];
  const answered = new Set(
    messages
      .slice(lastAnswer + 1)
      .filter((m): m is ToolMessage => m.getType() === "tool")
      .map((m) => m.tool_call_id),
  );
  return calls
    .map((call) => call.id)
    .filter((id): id is string => !!id && !answered.has(id))
    .map(
      (id) => new ToolMessage({ tool_call_id: id, content: TOOL_CALL_STOPPED }),
    );
}
