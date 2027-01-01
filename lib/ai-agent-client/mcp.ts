// @ts-nocheck — @langchain/mcp-adapters transport union vs MultiServerMCPClient generics.
import { MultiServerMCPClient } from "@langchain/mcp-adapters";
import os from "os";
import path from "path";
import type { MCPServerConfig } from "./types.ts";

/** Expand a leading `~` to the real home directory (shell doesn't do it for us). */
function expandHome(s: string): string {
  if (s === "~" || s.startsWith("~/") || s.startsWith("~\\")) {
    return path.join(os.homedir(), s.slice(1));
  }
  return s;
}

type MCPServerOptions = Parameters<typeof MultiServerMCPClient>[0];

/** Subset of NodeRuntime that MCP needs — keeps lib/ free of server-layer imports */
export interface MCPNodeRuntime {
  /** Path to `node` binary — used when command is "npx" and npxCli is set */
  nodeBin: string;
  /**
   * Absolute path to `npx-cli.js` (from a bundled npm package).
   * When provided, servers whose command is "npx" are invoked as
   * `node <npxCli> -y <pkg>` so the bundled runtime is used.
   */
  npxCli: string | null;
  /** `npm_config_cache` — passed as env so npm doesn't write to ~/.npm */
  cacheDir: string;
}

/**
 * Connect to one or more MCP servers and return their tools as LangChain tools.
 *
 * Servers that fail to connect are skipped with a warning — a bad MCP config
 * must not prevent the agent from responding.
 *
 * Call `cleanup()` on the returned object when done to close connections.
 *
 * @param servers      Enabled MCP server configs
 * @param nodeRuntime  Optional: bundled Node/npm paths for self-contained deployment.
 *                     When present, "npx" commands are rewritten to use the bundled runtime.
 */
export async function createMCPClient(
  servers: MCPServerConfig[],
  nodeRuntime?: MCPNodeRuntime,
): Promise<{
  tools: Awaited<ReturnType<MultiServerMCPClient["getTools"]>>;
  cleanup: () => Promise<void>;
}> {
  if (servers.length === 0) return { tools: [], cleanup: async () => {} };

  // Try each server individually so one bad config doesn't block the rest
  const clients: MultiServerMCPClient[] = [];
  const allTools: Awaited<ReturnType<MultiServerMCPClient["getTools"]>> = [];

  for (const server of servers) {
    let entry: MCPServerOptions[string];

    if (server.transport === "stdio") {
      let command = server.command!;
      let args = server.args ?? [];
      const env = { ...(server.env ?? {}) };

      // If the server uses "npx" and we have a bundled Node runtime, rewrite
      // the command to `<bundled-node> <npx-cli.js>` so the app works even
      // when no system Node/npx is installed.
      if (command === "npx" && nodeRuntime?.npxCli) {
        command = nodeRuntime.nodeBin;
        args = [nodeRuntime.npxCli, ...args];
        // Point npm cache at the app data dir rather than ~/.npm
        env["npm_config_cache"] = nodeRuntime.cacheDir;
      }

      entry = { transport: "stdio", command, args: args.map(expandHome), env };
    } else {
      entry = {
        transport: server.transport as "sse",
        url: server.url!,
      };
    }

    const serverMap: MCPServerOptions = { [server.name]: entry };

    try {
      const client = new MultiServerMCPClient(serverMap);
      await client.initializeConnections();
      const tools = await client.getTools();
      allTools.push(...tools);
      clients.push(client);
    } catch (err) {
      console.warn(
        `[mcp] skipping "${server.name}": ${err instanceof Error ? err.message : err}`,
      );
    }
  }

  return {
    tools: allTools,
    cleanup: async () => {
      for (const c of clients) {
        await c.close().catch(() => {});
      }
    },
  };
}
