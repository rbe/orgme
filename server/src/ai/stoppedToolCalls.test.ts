// id: ADR-0007
import { describe, expect, it } from "vitest";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { TOOL_CALL_STOPPED, stoppedToolAnswers } from "./stoppedToolCalls.ts";

/** ADR-0007 decision 11: a stop must not leave a thread the provider refuses. */

function askedFor(...ids: string[]): AIMessage {
  return new AIMessage({
    content: "",
    tool_calls: ids.map((id) => ({ id, name: "list_tasks", args: {} })),
  });
}

describe("stoppedToolAnswers", () => {
  it("answers each tool call of the last answer that has no result", () => {
    const answers = stoppedToolAnswers([
      new HumanMessage("Was steht an?"),
      askedFor("call_1", "call_2"),
      new ToolMessage({ tool_call_id: "call_1", content: "[]" }),
    ]);

    expect(answers.map((a) => [a.tool_call_id, a.content])).toEqual([
      ["call_2", TOOL_CALL_STOPPED],
    ]);
  });

  it("adds nothing when every tool call has its result", () => {
    expect(
      stoppedToolAnswers([
        new HumanMessage("Was steht an?"),
        askedFor("call_1"),
        new ToolMessage({ tool_call_id: "call_1", content: "[]" }),
        new AIMessage("Nichts."),
      ]),
    ).toEqual([]);
  });

  it("adds nothing to an empty thread or a thread without tools", () => {
    expect(stoppedToolAnswers([])).toEqual([]);
    expect(
      stoppedToolAnswers([new HumanMessage("Hallo"), new AIMessage("Hallo.")]),
    ).toEqual([]);
  });
});
