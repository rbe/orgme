/**
 * Resolves the Node binary and npx CLI path to use for spawning MCP child
 * processes. In production (SEA binary) we prefer the bundled copies that
 * live next to the executable; in dev mode we fall back to whatever is in PATH.
 */

import fs from "fs";
import path from "path";

export interface NodeRuntime {
  /** Path to the `node` binary to use when spawning MCP processes */
  nodeBin: string;
  /**
   * Absolute path to `npx-cli.js` from the bundled npm package.
   * When set, MCP stdio servers whose command is "npx" are rewritten to
   * `node npxCli -y <pkg>` so the bundled runtime is used end-to-end.
   * When null, the server command is left as-is (system npx is expected).
   */
  npxCli: string | null;
  /**
   * Directory to use as the npm package cache (`npm_config_cache`).
   * Kept inside the app's data dir to avoid polluting ~/.npm.
   */
  cacheDir: string;
}

let _cached: NodeRuntime | null = null;

/**
 * Returns (and caches) the resolved NodeRuntime.
 * @param dataDir  App data directory, e.g. ~/Documents/OrgMe
 */
export function getNodeRuntime(dataDir: string): NodeRuntime {
  if (_cached) return _cached;

  // The bundled node and npm live alongside the running executable.
  // In dev mode process.execPath is the raw tsx/node binary; the bundled
  // copies won't be present there, so we fall back gracefully.
  const execDir = path.dirname(process.execPath);
  const bundledNode = path.join(execDir, "node");
  const bundledNpxCli = path.join(
    execDir,
    "node_modules",
    "npm",
    "bin",
    "npx-cli.js",
  );

  const bundled = fs.existsSync(bundledNode) && fs.existsSync(bundledNpxCli);

  _cached = {
    nodeBin: bundled ? bundledNode : "node",
    npxCli: bundled ? bundledNpxCli : null,
    cacheDir: path.join(dataDir, ".npm-cache"),
  };

  if (bundled) {
    console.log(`[mcp] using bundled Node runtime: ${bundledNode}`);
  }

  return _cached;
}
