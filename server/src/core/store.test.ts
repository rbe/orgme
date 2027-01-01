// id: ADR-0006
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";
import type { EntryRow, Store } from "./store.ts";

/**
 * Two independent regressions in `server/src/core/store.ts`, pinned in one
 * file since both live in the `Store` class:
 *
 * 1. `searchEntries()` / `highlightMatches()` — the search snippet builder
 *    used to construct `new RegExp(q, "gi")` straight from the raw query
 *    (see the `highlightMatches` doc comment in `store.ts`). A regex
 *    metacharacter like `(` blew up the constructor and the throw escaped
 *    `GET /api/search` (`server/src/search/routes.ts`, a thin wrapper with
 *    no try/catch) as an HTTP 500 — but only for a query that at least one
 *    entry's content actually contained, since the snippet builder only
 *    runs over rows that already passed the `.includes()` substring filter.
 *    It's now index-based (`String.prototype.indexOf`), so it never
 *    constructs a RegExp from user input, and it HTML-escapes the raw text
 *    it echoes into the snippet.
 *
 * 2. `scheduleSave()` / `flushPendingSave()` — the debounced background save
 *    used to run in a detached `setTimeout` with no try/catch, so a disk
 *    write failure (ENOSPC, EACCES, a data dir that stopped existing) was an
 *    uncaught exception that took the whole process down. It's now caught
 *    and logged; `flushPendingSave()` (new) lets the SIGINT/SIGTERM hook in
 *    `index.ts` flush a pending write before `process.exit()`.
 */

// ─── 1. searchEntries / highlightMatches ───────────────────────────────────

async function startSearchServer(root: string) {
  vi.resetModules();
  const { initStore } = await import("./store.ts");
  const store = initStore(root);
  const { searchRouter } = await import("../search/routes.ts");

  const app = express();
  app.use("/api/search", searchRouter);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}`, store };
}

function makeEntry(id: string, content: string): EntryRow {
  const now = new Date().toISOString();
  return {
    id,
    date: "2026-07-14",
    time: "10:00",
    type: "note",
    content,
    status: "open",
    priority: null,
    complexity: null,
    deadline: null,
    follow_up: null,
    repeat: null,
    duration: null,
    last_day: null,
    location: null,
    deleted: 0,
    created_at: now,
    updated_at: now,
    file_path: path.join("fake", `${id}.md`),
  };
}

interface SearchHit {
  id: string;
  snippet: string;
}

describe("Store.searchEntries via GET /api/search (regex-metacharacter regression)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;
  let store: Store;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-search-test-"));
    ({ server, baseUrl, store } = await startSearchServer(tmpDir));
  });

  afterEach(() => {
    // Flush any debounced `upsertEntry` save before the temp dir is removed,
    // so a leftover 500ms timer never fires a write against a deleted path.
    store.flushPendingSave();
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function search(
    q: string,
  ): Promise<{ status: number; body: SearchHit[] }> {
    const res = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent(q)}`);
    const body = (await res.json()) as SearchHit[];
    return { status: res.status, body };
  }

  it("a literal '(' in the query no longer crashes the handler into a 500 (old: new RegExp('(', 'gi') threw 'Invalid regular expression')", async () => {
    store.upsertEntry(makeEntry("e-paren", "Meeting notes (important)"));
    const { status, body } = await search("(");
    expect(status).toBe(200);
    expect(body.find((r) => r.id === "e-paren")?.snippet).toContain(
      "<mark>(</mark>",
    );
  });

  it("'C++' in the query no longer crashes the handler into a 500 (old: new RegExp('C++', 'gi') threw 'Nothing to repeat')", async () => {
    store.upsertEntry(makeEntry("e-cpp", "wrote it in C++ yesterday"));
    const { status, body } = await search("C++");
    expect(status).toBe(200);
    expect(body.find((r) => r.id === "e-cpp")?.snippet).toContain(
      "<mark>C++</mark>",
    );
  });

  it("a bare '?' in the query no longer crashes the handler into a 500 (old: new RegExp('?', 'gi') threw 'Nothing to repeat')", async () => {
    store.upsertEntry(makeEntry("e-q", "are you coming or not?"));
    const { status, body } = await search("?");
    expect(status).toBe(200);
    expect(body.find((r) => r.id === "e-q")?.snippet).toContain(
      "<mark>?</mark>",
    );
  });

  it("a syntactically-valid-as-regex query ('a+') is matched as a LITERAL substring, not a regex quantifier (old: /a+/gi matched runs of 'a', highlighting only the 'a')", async () => {
    store.upsertEntry(makeEntry("e-aplus", "rating a+ achieved"));
    const { status, body } = await search("a+");
    expect(status).toBe(200);
    const snippet = body.find((r) => r.id === "e-aplus")?.snippet;
    expect(snippet).toContain("<mark>a+</mark>");
    expect(snippet).not.toContain("<mark>a</mark>+");
  });

  it("preserves the ORIGINAL casing of the matched text when the query differs in case (query 'ping(' also keeps this on the failing side of the '(' crash, so it genuinely exercises the old bug)", async () => {
    store.upsertEntry(makeEntry("e-case", "Ping PING(pong) test"));
    const { status, body } = await search("ping(");
    expect(status).toBe(200);
    const snippet = body.find((r) => r.id === "e-case")?.snippet;
    expect(snippet).toContain("<mark>PING(</mark>");
    expect(snippet).not.toContain("<mark>ping(</mark>");
  });

  it("HTML-escapes '<' and '&' from stored content instead of echoing them raw into the snippet", async () => {
    store.upsertEntry(makeEntry("e-escape", "1 < 2 & valid entry here"));
    const { status, body } = await search("valid");
    expect(status).toBe(200);
    const snippet = body.find((r) => r.id === "e-escape")?.snippet;
    expect(snippet).toContain("&lt;");
    expect(snippet).toContain("&amp;");
    expect(snippet).toContain("<mark>valid</mark>");
    // A raw, unescaped '<' must not leak into the snippet.
    expect(snippet).not.toContain(" < ");
  });

  it("returns matches newest first and keeps the 50 newest (ORGME-SEARCH-ORDER; old: the first 50 in index order, the oldest)", async () => {
    // Indexed oldest first, as `rebuildIndex` walks the year folders: 60
    // days from 2026-01-01, plus a second entry later on the newest day and
    // one without a time on it.
    for (let i = 0; i < 60; i++) {
      const date = new Date(Date.UTC(2026, 0, 1 + i))
        .toISOString()
        .slice(0, 10);
      store.upsertEntry({ ...makeEntry(`d${i}`, "Treffen"), date });
    }
    store.upsertEntry({
      ...makeEntry("late", "Treffen"),
      date: "2026-03-01",
      time: "18:30",
    });
    store.upsertEntry({
      ...makeEntry("untimed", "Treffen"),
      date: "2026-03-01",
      time: null,
    });

    const { status, body } = await search("Treffen");
    expect(status).toBe(200);
    expect(body).toHaveLength(50);
    // 2026-03-01 is day 59: 18:30, then 10:00, then the entry without a time.
    expect(body.slice(0, 4).map((r) => r.id)).toEqual([
      "late",
      "d59",
      "untimed",
      "d58",
    ]);
    expect(body.map((r) => r.id)).not.toContain("d0");
  });
});

// ─── 2. scheduleSave / flushPendingSave ────────────────────────────────────

describe("Store.scheduleSave / flushPendingSave (debounced-save crash regression)", () => {
  let tmpDir: string;
  let consoleErrorSpy: MockInstance<typeof console.error>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-store-save-test-"));
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    consoleErrorSpy.mockRestore();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("a debounced save whose write fails is caught and logged, not an uncaught exception (old: the detached setTimeout had no try/catch)", async () => {
    vi.resetModules();
    const { initStore } = await import("./store.ts");

    // Point the store's data root at a *file*, not a directory: every write
    // underneath it throws ENOTDIR, standing in for ENOSPC/EACCES/a missing
    // data dir per the store.ts comment on scheduleSave().
    const blockedPath = path.join(tmpDir, "blocked-as-dir");
    fs.writeFileSync(blockedPath, "not a directory");

    vi.useFakeTimers();
    const store = initStore(blockedPath);
    // Any index mutation schedules the 500ms debounced save. (Settings no
    // longer do: they are written through to settings.json —
    // ORGME-SETTINGS-IN-INDEX.)
    store.upsertEntry(makeEntry("e1", "text"));

    expect(() => vi.advanceTimersByTime(600)).not.toThrow();

    expect(consoleErrorSpy).toHaveBeenCalled();
    const [firstCallArgs] = consoleErrorSpy.mock.calls;
    expect(String(firstCallArgs[0])).toContain("[store] Failed to write");
  });

  it("flushPendingSave() writes immediately when a save is pending", async () => {
    vi.resetModules();
    const { initStore } = await import("./store.ts");
    const store = initStore(tmpDir);
    const indexPath = path.join(tmpDir, ".index.json");

    store.upsertEntry(makeEntry("e1", "text")); // schedules a debounced save, not yet written
    expect(fs.existsSync(indexPath)).toBe(false);

    store.flushPendingSave();

    expect(fs.existsSync(indexPath)).toBe(true);
    const onDisk = JSON.parse(fs.readFileSync(indexPath, "utf8"));
    expect(onDisk.entries.map((e: EntryRow) => e.id)).toEqual(["e1"]);
  });

  it("flushPendingSave() is a no-op (never throws, writes nothing) when no save is pending", async () => {
    vi.resetModules();
    const { initStore } = await import("./store.ts");
    const store = initStore(tmpDir);
    const indexPath = path.join(tmpDir, ".index.json");

    expect(() => store.flushPendingSave()).not.toThrow();
    expect(fs.existsSync(indexPath)).toBe(false);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});

// ─── 3. settings.json, and an unreadable .index.json ───────────────────────
//
// Settings used to live inside `.index.json`, the cache that `load()` started
// "fresh" whenever it could not parse it — so a truncated index wiped the API
// key, the MCP config and `meId` (ORGME-SETTINGS-IN-INDEX), and the next save
// overwrote the evidence (ORGME-UNREADABLE-OVERWRITE).

describe("Store: settings.json and an unreadable .index.json", () => {
  let tmpDir: string;
  let errorSpy: MockInstance<typeof console.error>;
  let logSpy: MockInstance<typeof console.log>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-store-settings-"));
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
    logSpy.mockRestore();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function freshStore(): Promise<Store> {
    vi.resetModules();
    const { initStore } = await import("./store.ts");
    return initStore(tmpDir);
  }

  const settingsPath = () => path.join(tmpDir, "settings.json");
  const indexPath = () => path.join(tmpDir, ".index.json");
  const readJson = (p: string): unknown =>
    JSON.parse(fs.readFileSync(p, "utf8"));

  it("writes settings through to settings.json at once, never into .index.json, and reads them back after a restart", async () => {
    const store = await freshStore();
    store.setSetting("aiModel", "llama3");

    expect(readJson(settingsPath())).toEqual({ aiModel: "llama3" });
    store.flushPendingSave();
    expect(fs.existsSync(indexPath())).toBe(false);

    const restarted = await freshStore();
    expect(restarted.getSetting("aiModel")).toBe("llama3");
  });

  it("adopts the settings an older .index.json carried, once, and drops them from the index", async () => {
    fs.writeFileSync(
      indexPath(),
      JSON.stringify({
        settings: [
          { key: "meId", value: "me-1" },
          { key: "aiApiKey", value: "sk-test" },
        ],
        entities: [],
        entries: [],
        entry_entities: [],
      }),
    );
    const store = await freshStore();

    expect(store.getSetting("meId")).toBe("me-1");
    expect(readJson(settingsPath())).toEqual({
      meId: "me-1",
      aiApiKey: "sk-test",
    });
    store.flushPendingSave();
    expect(readJson(indexPath())).not.toHaveProperty("settings");
  });

  it("moves an unreadable .index.json aside byte for byte and starts empty, settings intact", async () => {
    fs.writeFileSync(settingsPath(), JSON.stringify({ meName: "Alex" }));
    const broken = '{"entities": [},';
    fs.writeFileSync(indexPath(), broken);
    const store = await freshStore();

    const aside = fs
      .readdirSync(tmpDir)
      .filter((f) => f.startsWith(".index.json.unreadable-"));
    expect(aside).toHaveLength(1);
    expect(fs.readFileSync(path.join(tmpDir, aside[0]!), "utf8")).toBe(broken);
    expect(fs.existsSync(indexPath())).toBe(false);
    expect(store.queryEntries({})).toEqual([]);
    expect(store.getSetting("meName")).toBe("Alex");
    expect(String(errorSpy.mock.calls[0]?.[0])).toContain(
      ".index.json is unreadable",
    );
  });

  it("never overwrites an unreadable settings.json: defaults on read, a German error on write, and a repair is picked up without a restart", async () => {
    const broken = '{ "aiModel": "llama3", }';
    fs.writeFileSync(settingsPath(), broken);
    const store = await freshStore();

    expect(store.getSetting("aiModel")).toBeUndefined();
    expect(() => store.setSetting("meName", "Alex")).toThrow(
      /settings\.json ist beschädigt/,
    );
    expect(fs.readFileSync(settingsPath(), "utf8")).toBe(broken);

    fs.writeFileSync(settingsPath(), '{ "aiModel": "llama3" }'); // repaired by hand
    expect(store.getSetting("aiModel")).toBe("llama3");
    store.setSetting("meName", "Alex");
    expect(readJson(settingsPath())).toEqual({
      aiModel: "llama3",
      meName: "Alex",
    });
  });

  it("reads a hand-edited non-string value as its JSON text rather than rejecting the file", async () => {
    fs.writeFileSync(
      settingsPath(),
      JSON.stringify({ aiThinking: true, aiSubsystemTools: {} }),
    );
    const store = await freshStore();
    expect(store.getSetting("aiThinking")).toBe("true");
    expect(store.getSetting("aiSubsystemTools")).toBe("{}");
  });
});
