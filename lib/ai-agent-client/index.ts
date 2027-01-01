// ── Types ─────────────────────────────────────────────────────────────────────
export type {
  AIConnection,
  AIMessage,
  MCPTransport,
  MCPServerConfig,
  AgentConfig,
  AgentStreamEvent,
  ConfirmAction,
} from "./types.ts";

// ── LangChain model bridge ────────────────────────────────────────────────────
export { createChatModel } from "./models.ts";

// ── Checkpointing ─────────────────────────────────────────────────────────────
export { createCheckpointer } from "./checkpointer.ts";

// ── MCP ───────────────────────────────────────────────────────────────────────
export { createMCPClient } from "./mcp.ts";

// ── Graph builders ────────────────────────────────────────────────────────────
export { buildReactAgent } from "./graphs/react-agent.ts";
export type { ReActAgentResult } from "./graphs/react-agent.ts";

// ── Streaming helpers ─────────────────────────────────────────────────────────
export { initSSE, writeSSEEvent, streamAgentToSSE } from "./streaming.ts";
