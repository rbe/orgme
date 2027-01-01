// ── The AI service ────────────────────────────────────────────────────────────

/**
 * How the agent reaches the AI service of `rbe/orgme-ai` (rule 18 of
 * `rbe/orgme-contract`). The service holds the provider, the model, and the
 * keys, so none of them is here.
 */
export interface AIConnection {
  /** The address in front of `/chat/completions`. */
  baseUrl: string;
  token: string;
  headers: Record<string, string>;
  /** A `fetch` that trusts only the certificate of the service. */
  fetch: typeof globalThis.fetch;
  /** Asks a thinking model for its thinking. Opt-in: a model without it can refuse. */
  thinking?: boolean;
}

export interface AIMessage {
  role: "user" | "assistant";
  content: string;
}

// ── MCP ───────────────────────────────────────────────────────────────────────

export type MCPTransport = "stdio" | "sse" | "http";

export interface MCPServerConfig {
  name: string;
  transport: MCPTransport;
  /** stdio only */
  command?: string;
  /** stdio only */
  args?: string[];
  /** sse / http */
  url?: string;
  env?: Record<string, string>;
}

// ── Agent / Graph ─────────────────────────────────────────────────────────────

export interface AgentConfig {
  connection: AIConnection;
  systemPrompt?: string;
  /** Directory for one JSON file per thread; omit for in-memory checkpointing */
  checkpointPath?: string;
  /** Tool rounds before the run stops with `GraphRecursionError`; omit for LangGraph's default. */
  maxIterations?: number;
  /** LangChain DynamicStructuredTool instances */
  additionalTools?: unknown[];
  mcpServers?: MCPServerConfig[];
}

/** Events emitted by the agent SSE stream */
export type AgentStreamEvent =
  | { type: "token"; content: string }
  /** The thinking of the model */
  | { type: "thinking"; content: string }
  | { type: "tool_start"; tool: string; input: Record<string, unknown> }
  | { type: "tool_end"; tool: string; output: string }
  /** A tool that reaches the internet waits for the owner's confirmation (ADR-0025 decision 12). */
  | { type: "confirm"; action: ConfirmAction }
  | { type: "done"; content: string }
  | { type: "error"; message: string };

/** A tool call that waits for the owner's confirmation in the dialog of the assistant. */
export interface ConfirmAction {
  /** The id for `POST /api/ai/actions/:id/confirm` and `.../cancel`. */
  id: string;
  /** The subsystem that runs the tool. */
  subsystem: string;
  /** The name of the tool in the assistant, such as `reelbox_download`. */
  tool: string;
  /** The description of the tool. */
  description: string;
  /** The arguments of the model. */
  args: Record<string, unknown>;
  /** The hosts that the tool names, and those of the web addresses in the arguments. */
  hosts: string[];
}
