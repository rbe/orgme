// id: ADR-0011
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { writeJournalFile } from "./markdown.ts";
import type { Store } from "../core/store.ts";

/**
 * `rebuildIndex` (`server/src/journal/indexer.ts`) used to only ever ADD or
 * UPDATE rows from the markdown files it finds on disk. A row whose file was
 * deleted outside the app (Finder, `rm`, a sync client) survived forever as
 * a ghost: listed and searchable, but not editable (see
 * `journal/routes.test.ts` for the route-level 404 regression). It now also
 * prunes rows whose `file_path` no longer exists on disk (`pruneMissingFiles`),
 * while leaving rows for files that still exist untouched.
 */
async function freshIndex(root: string) {
  vi.resetModules();
  const { initStore, getStore } = await import("../core/store.ts");
  initStore(root);
  const { rebuildIndex } = await import("./indexer.ts");
  return { store: getStore(), rebuildIndex };
}

describe("rebuildIndex prunes rows for deleted journal files", () => {
  let tmpDir: string;
  let store: Store;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-indexer-test-"));
  });

  afterEach(() => {
    store?.flushPendingSave();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("drops the row for a file that vanished between two rebuilds, but keeps the row for a file that still exists (old: rebuildIndex never pruned, the ghost row survived)", async () => {
    const keepPath = path.join(tmpDir, "journal", "2026", "2026-07-10.md");
    const gonePath = path.join(tmpDir, "journal", "2026", "2026-07-11.md");

    writeJournalFile(keepPath, {
      date: "2026-07-10",
      refs: {},
      entries: [
        {
          meta: { id: "keep-1", type: "note", time: "09:00", status: "open" },
          content: "Entry that survives",
        },
      ],
    });
    writeJournalFile(gonePath, {
      date: "2026-07-11",
      refs: {},
      entries: [
        {
          meta: { id: "gone-1", type: "note", time: "09:00", status: "open" },
          content: "Entry whose file will vanish",
        },
      ],
    });

    const indexed = await freshIndex(tmpDir);
    store = indexed.store;
    indexed.rebuildIndex(tmpDir);

    // Both rows indexed on the first pass.
    expect(store.getEntry("keep-1")).toBeTruthy();
    expect(store.getEntry("gone-1")).toBeTruthy();

    // The file disappears outside the app (Finder, rm, sync client)...
    fs.rmSync(gonePath);

    // ...and a later rebuild (e.g. on next startup) must prune its row.
    indexed.rebuildIndex(tmpDir);

    expect(store.getEntry("keep-1")).toBeTruthy();
    expect(store.getEntry("gone-1")).toBeUndefined();
  });
});

/**
 * `indexJournalFile` upserted the entries it found and never dropped the ones
 * a day file no longer had: an entry block deleted in an editor stayed in the
 * index, listed and searchable, while every write answered that it was gone
 * from the file (ORGME-JOURNAL-GHOST-ENTRY).
 */
describe("ORGME-JOURNAL-GHOST-ENTRY: indexJournalFile drops entries removed from the file", () => {
  let tmpDir: string;
  let store: Store;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-indexer-ghost-"));
  });

  afterEach(() => {
    store?.flushPendingSave();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("drops the row of a block deleted from the day file, keeps the others, and leaves other files' rows alone (old: the row stayed)", async () => {
    const day = path.join(tmpDir, "journal", "2026", "2026-07-10.md");
    const other = path.join(tmpDir, "journal", "2026", "2026-07-11.md");
    const note = (id: string, content: string) => ({
      meta: {
        id,
        type: "note" as const,
        time: "09:00",
        status: "open" as const,
      },
      content,
    });
    writeJournalFile(day, {
      date: "2026-07-10",
      refs: {},
      entries: [note("keep-1", "Bleibt"), note("cut-1", "Wird gelöscht")],
    });
    writeJournalFile(other, {
      date: "2026-07-11",
      refs: {},
      entries: [note("other-1", "Anderer Tag")],
    });

    vi.resetModules();
    const { initStore, getStore } = await import("../core/store.ts");
    initStore(tmpDir);
    store = getStore();
    const { indexJournalFile } = await import("./indexer.ts");
    indexJournalFile(day);
    indexJournalFile(other);
    expect(store.getEntry("cut-1")).toBeTruthy();

    // The owner deletes one block in an editor; the watcher re-indexes the file.
    writeJournalFile(day, {
      date: "2026-07-10",
      refs: {},
      entries: [note("keep-1", "Bleibt")],
    });
    indexJournalFile(day);

    expect(store.getEntry("cut-1")).toBeUndefined();
    expect(store.searchEntries("gelöscht")).toEqual([]);
    expect(store.getEntry("keep-1")).toBeTruthy();
    expect(store.getEntry("other-1")).toBeTruthy();
  });
});

/**
 * Mentions in entry text matched `[@#][\w-]+`, and `\w` is ASCII only:
 * `@Jürgen` looked up `@J` and `#Küche` looked up `#K`, so neither was
 * linked (ORGME-MENTION-UNICODE).
 */
describe("ORGME-MENTION-UNICODE: indexJournalFile links names with umlauts", () => {
  let tmpDir: string;
  let store: Store;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-indexer-mention-"));
  });

  afterEach(() => {
    store?.flushPendingSave();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("links @Jürgen and #Küche from the entry text (old: no link)", async () => {
    const day = path.join(tmpDir, "journal", "2026", "2026-07-10.md");
    writeJournalFile(day, {
      date: "2026-07-10",
      refs: { "@Jürgen": "person-j", "#Küche": "topic-k" },
      entries: [
        {
          meta: { id: "e1", type: "note", time: "09:00", status: "open" },
          content: "Mit @Jürgen die #Küche planen",
        },
      ],
    });

    vi.resetModules();
    const { initStore, getStore } = await import("../core/store.ts");
    initStore(tmpDir);
    store = getStore();
    const now = new Date().toISOString();
    for (const [id, type, name] of [
      ["person-j", "person", "Jürgen"],
      ["topic-k", "topic", "Küche"],
    ] as const) {
      store.upsertEntity({
        id,
        type,
        name,
        created_at: now,
        updated_at: now,
        deleted: 0,
        file_path: path.join(tmpDir, "entities", `${id}.md`),
      });
    }
    const { indexJournalFile } = await import("./indexer.ts");
    indexJournalFile(day);

    expect(
      store
        .getEntryEntities("e1")
        .map((e) => `${e.id}:${e.role}`)
        .sort(),
    ).toEqual(["person-j:mention", "topic-k:mention"]);
  });
});

describe("indexEntityFile and names", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-entity-test-"));
    fs.mkdirSync(path.join(tmpDir, "entities"));
  });

  afterEach(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  it("leaves out an entity file whose name is no text, names the file, and lists the others", async () => {
    const write = (file: string, name: string) =>
      fs.writeFileSync(
        path.join(tmpDir, "entities", file),
        `---\nid: ${file}\ntype: topic\nname: ${name}\n---\n`,
      );
    write("bad.md", "2024");
    write("good.md", "Garten");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

    const { store, rebuildIndex } = await freshIndex(tmpDir);
    rebuildIndex(tmpDir);

    expect(store.queryEntities({}).map((e) => e.name)).toEqual(["Garten"]);
    expect(warned.mock.calls.flat().join(" ")).toContain("bad.md");
    warned.mockRestore();
    store.flushPendingSave();
  });

  it("links a mention that is written in another letter case than the name", async () => {
    fs.writeFileSync(
      path.join(tmpDir, "entities", "anna.md"),
      "---\nid: anna-id\ntype: person\nname: Anna\n---\n",
    );
    const file = path.join(tmpDir, "journal", "2026", "2026-12-27.md");
    writeJournalFile(file, {
      date: "2026-12-27",
      refs: { "@Anna": "anna-id" },
      entries: [
        {
          meta: { id: "e1", type: "note", time: "09:00", status: "open" },
          content: "Anruf bei @anna",
        },
      ],
    });
    const { store, rebuildIndex } = await freshIndex(tmpDir);
    rebuildIndex(tmpDir);
    expect(store.getEntryEntities("e1")).toMatchObject([
      { id: "anna-id", role: "mention" },
    ]);
    store.flushPendingSave();
  });
});
