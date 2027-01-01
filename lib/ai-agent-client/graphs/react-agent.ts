import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { SystemMessage, type BaseMessage } from "@langchain/core/messages";
import type { DynamicStructuredTool } from "@langchain/core/tools";
import { createChatModel } from "../models.ts";
import { createCheckpointer } from "../checkpointer.ts";
import { createMCPClient } from "../mcp.ts";
import { withTextOnlyToolResults } from "../textOnly.ts";
import type { AgentConfig } from "../types.ts";

export interface ReActAgentResult {
  agent: ReturnType<typeof createReactAgent>;
  /** Call after the request completes to close MCP server connections */
  cleanup: () => Promise<void>;
  /**
   * The graph's `recursionLimit` for `maxIterations`: one model step and one
   * tool step per iteration, plus the final model step. Pass it in the run's
   * config; `undefined` keeps LangGraph's default. A run that reaches it
   * throws `GraphRecursionError`.
   */
  recursionLimit: number | undefined;
}

/** The `recursionLimit` that allows `maxIterations` tool rounds and one final answer. */
export function recursionLimitFor(
  maxIterations: number | undefined,
): number | undefined {
  return maxIterations === undefined ? undefined : 2 * maxIterations + 1;
}

/** What the model reads in one step: the system prompt, and the thread as text. */
function modelInput(systemPrompt: string | undefined) {
  const first = systemPrompt ? [new SystemMessage(systemPrompt)] : [];
  return (messages: BaseMessage[]) => [
    ...first,
    ...withTextOnlyToolResults(messages),
  ];
}

/**
 * Build a ReAct agent with optional MCP tools, local tools, and a checkpointer.
 * The agent uses LangGraph's prebuilt createReactAgent under the hood.
 */
export async function buildReactAgent(
  config: AgentConfig,
): Promise<ReActAgentResult> {
  const model = createChatModel(config.connection);

  const mcp = config.mcpServers?.length
    ? await createMCPClient(config.mcpServers)
    : { tools: [], cleanup: async () => {} };

  const tools: DynamicStructuredTool[] = [
    ...mcp.tools,
    ...((config.additionalTools as DynamicStructuredTool[]) ?? []),
  ];

  const checkpointer = createCheckpointer(config.checkpointPath);

  const agent = createReactAgent({
    llm: model,
    tools,
    checkpointSaver: checkpointer,
    messageModifier: modelInput(config.systemPrompt),
  });

  return {
    agent,
    cleanup: mcp.cleanup,
    recursionLimit: recursionLimitFor(config.maxIterations),
  };
}
