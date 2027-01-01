import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  enabledInvoiceTools,
  INVOICE_FINAL_TOOL_NAME,
  INVOICE_WRITE_TOOL_NAMES,
} from "../invoices/aiTools.ts";
import type { ToolKind } from "@rbe/orgme-contract";
import { createAssistantTools } from "./assistantTools.ts";
import { getSettings } from "../settings/settings.ts";
import { enabledSubsystemTools } from "../subsystems/subsystemTools.ts";
import {
  createSubsystemAiTools,
  subsystemToolKinds,
} from "./subsystemAiTools.ts";

/**
 * OrgMe as an MCP server (ADR-0007): the tools of the in-app assistant,
 * unchanged, for MCP clients on this machine. The invoice tools write drafts
 * and the final sent mark; they are annotated as writes, and the sent mark as
 * destructive. A new assistant tool appears here without extra code.
 */

const MCP_SERVER_NAME = "orgme";
const MCP_SERVER_VERSION = "0.1.0";
const TOOL_FAILED_TEXT =
  "Das Werkzeug ist fehlgeschlagen. Details stehen im OrgMe-Server-Log.";

type AssistantTool = ReturnType<typeof createAssistantTools>[number];

function textResult(text: string): CallToolResult {
  return { content: [{ type: "text", text }] };
}

/** The text a LangChain tool returned; a non-string result is serialised. */
function outputText(output: unknown): string {
  return typeof output === "string" ? output : JSON.stringify(output);
}

const WRITE_TOOLS: ReadonlySet<string> = new Set(INVOICE_WRITE_TOOL_NAMES);

/** The kind of an OrgMe tool by its name: the invoice tools write, the final sent mark counts as a delete, and the rest reads. */
function kindOfOrgMeTool(name: string): ToolKind {
  if (!WRITE_TOOLS.has(name)) return "read";
  return name === INVOICE_FINAL_TOOL_NAME ? "delete" : "write";
}

/** MCP hints of one tool: reads are read-only, writes are not, deletes are destructive. */
export function annotationsOf(kind: ToolKind) {
  if (kind === "read") return { readOnlyHint: true };
  return kind === "delete"
    ? { readOnlyHint: false, destructiveHint: true }
    : { readOnlyHint: false };
}

/**
 * Registers one LangChain tool: same name, description and zod input schema.
 * The SDK validates the arguments before the handler runs; a throw inside the
 * tool becomes `isError` with a fixed text, and the cause goes to the log
 * once, without the arguments.
 */
function registerAssistantTool(
  server: McpServer,
  assistantTool: AssistantTool,
  kind: ToolKind,
) {
  const invokable = assistantTool as unknown as {
    invoke: (args: unknown) => Promise<unknown>;
  };
  server.registerTool(
    assistantTool.name,
    {
      description: assistantTool.description,
      inputSchema: assistantTool.schema as never,
      annotations: annotationsOf(kind),
    },
    (async (args: unknown): Promise<CallToolResult> => {
      try {
        return textResult(outputText(await invokable.invoke(args)));
      } catch (err) {
        console.error(`[mcp] tool ${assistantTool.name} failed:`, err);
        return { ...textResult(TOOL_FAILED_TEXT), isError: true };
      }
    }) as never,
  );
}

/**
 * The MCP server of one request: the assistant's tools, then the tools of
 * each subsystem whose switch is on, without the tools that reach the
 * internet (no dialog here, owner 2026-12-20, W-39).
 */
export async function createOrgMeMcpServer(): Promise<McpServer> {
  const server = new McpServer({
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION,
  });
  const settings = getSettings();
  const items = await enabledSubsystemTools(
    settings.dataDir,
    settings.aiSubsystemTools,
  );
  for (const orgMeTool of [
    ...createAssistantTools(),
    ...enabledInvoiceTools(settings.dataDir, items),
  ])
    registerAssistantTool(
      server,
      orgMeTool as unknown as AssistantTool,
      kindOfOrgMeTool(orgMeTool.name),
    );
  const kinds = subsystemToolKinds(items);
  for (const subsystemTool of createSubsystemAiTools(settings.dataDir, items))
    registerAssistantTool(
      server,
      subsystemTool as unknown as AssistantTool,
      kinds.get(subsystemTool.name) ?? "write",
    );
  return server;
}
