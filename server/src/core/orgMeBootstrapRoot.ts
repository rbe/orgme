import fs from "fs";
import os from "os";
import path from "path";

function expandUserDataPath(p: string): string {
  const t = p.trim();
  if (t.startsWith("~/")) return path.join(os.homedir(), t.slice(2));
  if (t === "~") return os.homedir();
  return t;
}

/** `--data-dir` (value as next argv or `=path`). Same effect as **`ORGME_DATADIR`**. */
function parseDataDirFromArgv(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--data-dir") {
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) return next;
      return undefined;
    }
    if (a.startsWith("--data-dir=")) return a.slice("--data-dir=".length);
  }
  return undefined;
}

/**
 * OrgMe data root: `.index.json`, journal, entities, agent checkpoints, and one folder
 * for each subsystem.
 * Override default **`~/Documents/OrgMe`** with **`--data-dir`** (CLI) or **`ORGME_DATADIR`**
 * (env); same semantics. CLI wins when both are set.
 */
export function resolveOrgMeDataDir(): string {
  const raw =
    parseDataDirFromArgv(process.argv) ?? process.env.ORGME_DATADIR?.trim();
  if (raw) {
    return path.resolve(expandUserDataPath(raw));
  }
  return path.join(os.homedir(), "Documents", "OrgMe");
}

export function isNonDefaultOrgMeDataDir(resolved: string): boolean {
  const def = path.join(os.homedir(), "Documents", "OrgMe");
  try {
    return fs.realpathSync(resolved) !== fs.realpathSync(def);
  } catch {
    return path.normalize(resolved) !== path.normalize(def);
  }
}
