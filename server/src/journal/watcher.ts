import chokidar from "chokidar";
import path from "path";
import { indexEntityFile, indexJournalFile } from "./indexer.ts";
import { getStore } from "../core/store.ts";

/**
 * Drop the store rows that came from `filePath` after it was deleted on disk
 * (Finder, `rm`, a sync client). Without this the row survives as a ghost:
 * listed and searchable, but not editable — its markdown block is gone, so
 * `PUT`/`DELETE /api/entries/:id` cannot find it.
 *
 * Rows are keyed on `file_path`, so a *moved* file is safe: chokidar's `add`
 * for the new path re-indexes it under that path, and this purge only matches
 * the old one. Returns the number of removed rows, or `null` when `filePath`
 * is not an indexed markdown file.
 */
export function unindexFile(dataDir: string, filePath: string): number | null {
  if (!filePath.endsWith(".md")) return null;
  const rel = path.relative(dataDir, filePath);
  const store = getStore();
  if (rel.startsWith("entities/")) return store.purgeEntitiesForFile(filePath);
  if (rel.startsWith("journal/")) return store.purgeEntriesForFile(filePath);
  return null;
}

/** The folders of the data root that hold indexed Markdown files. */
const INDEXED_FOLDERS = new Set(["entities", "journal"]);

/**
 * True for a path the watcher leaves out. The data root also holds the folder
 * of each subsystem (ADR-0025 decision 6), such as a mail archive, and only
 * that subsystem reads it.
 */
export function isUnwatched(dataDir: string, filePath: string): boolean {
  const rel = path.relative(dataDir, filePath);
  if (rel === "") return false;
  if (!INDEXED_FOLDERS.has(rel.split(path.sep)[0])) return true;
  return /(^|[/\\])\.|\.json$|\.db$/.test(rel);
}

export function startWatcher(dataDir: string) {
  const watcher = chokidar.watch(dataDir, {
    ignored: (filePath: string) => isUnwatched(dataDir, filePath),
    persistent: true,
    ignoreInitial: true,
  });

  const handle = (filePath: string) => {
    if (!filePath.endsWith(".md")) return;
    const rel = path.relative(dataDir, filePath);
    const isEntity = rel.startsWith("entities/");
    if (!isEntity && !rel.startsWith("journal/")) return;
    try {
      if (isEntity) indexEntityFile(filePath);
      else indexJournalFile(filePath);
      getStore().save();
      console.log(`[watcher] Re-indexed: ${rel}`);
    } catch (e) {
      console.warn(`[watcher] Error indexing ${rel}:`, e);
    }
  };

  const handleUnlink = (filePath: string) => {
    const rel = path.relative(dataDir, filePath);
    try {
      const removed = unindexFile(dataDir, filePath);
      if (removed === null) return;
      getStore().save();
      console.log(`[watcher] Removed ${removed} row(s) for deleted: ${rel}`);
    } catch (e) {
      console.warn(`[watcher] Error unindexing ${rel}:`, e);
    }
  };

  watcher
    .on("add", handle)
    .on("change", handle)
    .on("unlink", handleUnlink)
    // Without a listener, an error of the file system (no more watches, no
    // permission) would stop the server.
    .on("error", (e) => console.error("[watcher] Error:", e));
  console.log(`[watcher] Watching ${dataDir}`);
  return watcher;
}
