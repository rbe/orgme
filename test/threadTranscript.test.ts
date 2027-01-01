// id: ADR-0007
import { describe, expect, it } from "vitest";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { threadTranscript } from "../server/src/ai/threadTranscript.ts";

/**
 * `threadTranscript` turns a stored agent thread into what `AgentChat` shows
 * when the user continues it (ORGME-AGENT-RESUME-HISTORY). Before, a
 * continued conversation started with an empty transcript although the model
 * still saw every earlier turn.
 */
describe("threadTranscript", () => {
  it("folds each turn's model and tool messages into one answer", () => {
    const transcript = threadTranscript([
      new HumanMessage("Was steht heute an?"),
      new AIMessage({
        content: "Ich schaue nach.",
        tool_calls: [{ id: "c1", name: "list_tasks", args: { day: "heute" } }],
      }),
      new ToolMessage({ content: "2 Aufgaben", tool_call_id: "c1" }),
      new AIMessage("Zwei Aufgaben."),
      new HumanMessage("Und morgen?"),
      new AIMessage("Nichts."),
    ]);
    expect(transcript).toEqual([
      { role: "user", content: "Was steht heute an?" },
      {
        role: "assistant",
        content: "Zwei Aufgaben.",
        toolCalls: [
          { tool: "list_tasks", input: { day: "heute" }, output: "2 Aufgaben" },
        ],
      },
      { role: "user", content: "Und morgen?" },
      { role: "assistant", content: "Nichts." },
    ]);
  });

  it("reads the text parts of a list content and cuts a tool result to 400 characters", () => {
    const transcript = threadTranscript([
      new HumanMessage({ content: [{ type: "text", text: "Hallo" }] }),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "c1", name: "get_entry", args: {} }],
      }),
      new ToolMessage({ content: "x".repeat(1000), tool_call_id: "c1" }),
      new AIMessage({
        content: [
          { type: "thinking", thinking: "geheim" },
          { type: "text", text: "Hallo zurück" },
        ],
      }),
    ]);
    expect(transcript[0]).toEqual({ role: "user", content: "Hallo" });
    expect(transcript[1]!.content).toBe("Hallo zurück");
    expect(transcript[1]!.toolCalls![0]!.output).toHaveLength(400);
  });

  it("shows a question whose turn failed without an answer", () => {
    expect(threadTranscript([new HumanMessage("Hallo")])).toEqual([
      { role: "user", content: "Hallo" },
    ]);
  });
});
