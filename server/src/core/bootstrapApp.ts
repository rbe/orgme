import fs from "fs";
import path from "path";
import { getStore, initStore } from "./store.ts";
import { rebuildIndex } from "../journal/indexer.ts";
import { startRepeatingTasks } from "../journal/repeatingTask.ts";
import { startWatcher } from "../journal/watcher.ts";
import {
  isNonDefaultOrgMeDataDir,
  resolveOrgMeDataDir,
} from "./orgMeBootstrapRoot.ts";

/** Initialise journal store, index markdown, and filesystem watcher. Returns resolved data root. */
export function bootstrapApp(): string {
  const bootstrapRoot = resolveOrgMeDataDir();
  fs.mkdirSync(bootstrapRoot, { recursive: true });
  if (isNonDefaultOrgMeDataDir(bootstrapRoot)) {
    console.log(
      `[app] Using non-default data root (ORGME_DATADIR / --data-dir): ${bootstrapRoot}`,
    );
  }
  initStore(bootstrapRoot);
  const dataDir = getStore().getRootDir();
  fs.mkdirSync(path.join(dataDir, "entities"), { recursive: true });
  fs.mkdirSync(path.join(dataDir, "journal"), { recursive: true });
  console.log(`[app] Indexing ${dataDir}…`);
  rebuildIndex(dataDir);
  console.log(`[app] Index ready.`);
  startRepeatingTasks();
  startWatcher(dataDir);
  return dataDir;
}
