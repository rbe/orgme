// id: ADR-0011
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { writeJournalFile } from "./markdown.ts";
import type { Store } from "../core/store.ts";

/**
 * `unindexFile` (`server/src/journal/watcher.ts`, new export) is what the
 * chokidar `unlink` handler calls so a deleted journal file's rows stop
 * being ghosts (see `journal/indexer.test.ts` for the `rebuildIndex` side of
 * the same fix, and `journal/routes.test.ts` for the route-level 404). Under
 * the old watcher there was no `unlink` handling and no `unindexFile` export
 * at all, so a deleted file's rows were never purged between restarts.
 */
async function freshWatcher(root: string) {
  vi.resetModules();
  const { initStore, getStore } = await import("../core/store.ts");
  initStore(root);
  const { indexJournalFile } = await import("./indexer.ts");
  const { unindexFile } = await import("./watcher.ts");
  return { store: getStore(), indexJournalFile, unindexFile };
}

describe("unindexFile (watcher.ts unlink handling)", () => {
  let tmpDir: string;
  let store: Store;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-watcher-test-"));
  });

  afterEach(() => {
    store?.flushPendingSave();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("purges rows for a deleted journal file, is null for a non-markdown path, and leaves rows filed under a different path untouched — the moved-file case (old: unindexFile did not exist)", async () => {
    const oldPath = path.join(tmpDir, "journal", "2026", "2026-07-10.md");
    const newPath = path.join(
      tmpDir,
      "journal",
      "2026",
      "2026-07-10-renamed.md",
    );

    writeJournalFile(oldPath, {
      date: "2026-07-10",
      refs: {},
      entries: [
        {
          meta: { id: "old-1", type: "note", time: "09:00", status: "open" },
          content: "content at the old path",
        },
      ],
    });
    writeJournalFile(newPath, {
      date: "2026-07-10",
      refs: {},
      entries: [
        {
          meta: { id: "new-1", type: "note", time: "09:00", status: "open" },
          content: "content re-indexed at the new path after a move",
        },
      ],
    });

    const ctx = await freshWatcher(tmpDir);
    store = ctx.store;
    // Mirrors chokidar's "add" firing for both paths (the move already
    // re-indexed the new path before "unlink" for the old path arrives).
    ctx.indexJournalFile(oldPath);
    ctx.indexJournalFile(newPath);

    expect(store.getEntry("old-1")).toBeTruthy();
    expect(store.getEntry("new-1")).toBeTruthy();

    // A non-markdown path (e.g. a JSON file of a subsystem) is not this module's
    // concern and must be a no-op, not an accidental purge.
    const jsonPath = path.join(tmpDir, "finance", "tx_2026-07.json");
    expect(ctx.unindexFile(tmpDir, jsonPath)).toBeNull();

    // Deleting the OLD file's rows must not touch the NEW path's rows, even
    // though both came from "the same" journal file conceptually — purging
    // is keyed on file_path, exactly so a moved file is safe.
    const removed = ctx.unindexFile(tmpDir, oldPath);
    expect(removed).toBe(1);
    expect(store.getEntry("old-1")).toBeUndefined();
    expect(store.getEntry("new-1")).toBeTruthy();
  });
});

describe("isUnwatched", () => {
  it("watches the Markdown folders and leaves out the folders of the subsystems", async () => {
    const { isUnwatched } = await import("./watcher.ts");
    const root = path.join(os.tmpdir(), ".hidden-parent", "OrgMe");
    const watched = (...parts: string[]) =>
      !isUnwatched(root, path.join(root, ...parts));
    expect(watched()).toBe(true);
    expect(watched("journal", "2026", "2026-12-27.md")).toBe(true);
    expect(watched("entities")).toBe(true);
    expect(watched("emailtodisk", "mail", "a.md")).toBe(false);
    expect(watched("reelbox")).toBe(false);
    expect(watched("journal", ".obsidian", "x.md")).toBe(false);
  });
});
