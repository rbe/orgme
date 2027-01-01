import { ToolMessage, type BaseMessage } from "@langchain/core/messages";

/** What the model reads in place of a part that is no text, such as an image of an MCP server. */
export const PART_LEFT_OUT =
  "[A part of this result is not a text, so it was left out.]";

function textOfParts(parts: Exclude<ToolMessage["content"], string>): string {
  return parts
    .map((part) =>
      part.type === "text" && typeof part.text === "string"
        ? part.text
        : PART_LEFT_OUT,
    )
    .join("\n");
}

/**
 * The messages with each tool result as plain text. The AI service refuses a
 * request with any other part, and a stored thread would send that part again
 * with every later turn.
 */
export function withTextOnlyToolResults(
  messages: BaseMessage[],
): BaseMessage[] {
  return messages.map((message) => {
    if (!ToolMessage.isInstance(message) || typeof message.content === "string")
      return message;
    return new ToolMessage({
      id: message.id,
      name: message.name,
      status: message.status,
      tool_call_id: message.tool_call_id,
      content: textOfParts(message.content),
    });
  });
}
