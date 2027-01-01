/**
 * Pure-JS in-memory store (no native SQLite).
 *
 * Two files in the data directory, with different jobs:
 * - `.index.json` — a **cache** of the markdown files: rebuilt from them on
 *   startup, partially updated on writes, saved on a debounce. Losing it
 *   loses nothing.
 * - `settings.json` — the owner's **settings** (name, AI provider, API key,
 *   MCP servers): not derivable from anything, so written through at once
 *   and never overwritten while unreadable (ORGME-SETTINGS-IN-INDEX).
 *
 * All public methods are synchronous (matches the original SQLite API surface).
 */

import fs from "fs";
import path from "path";
import { atomicWriteFileSync } from "./atomicWrite.ts";
import {
  UnreadableDataFileError,
  isJsonObject,
  readJsonFile,
  writeJsonFile,
} from "./dataFile.ts";
import type { EntityCounts } from "../../../shared/src/kernel/types.ts";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface EntityRow {
  id: string;
  type: "person" | "topic";
  name: string;
  created_at: string;
  updated_at: string;
  deleted: number; // 0 | 1
  file_path: string;
}

export interface EntryRow {
  id: string;
  date: string;
  time: string | null;
  type: "note" | "task" | "event";
  content: string;
  status: string; // "open" | "ongoing" | "finished"
  priority: string | null;
  complexity: string | null;
  deadline: string | null;
  follow_up: string | null;
  repeat: string | null;
  duration: string | null;
  last_day: string | null;
  location: string | null;
  deleted: number; // 0 | 1
  created_at: string;
  updated_at: string;
  file_path: string;
}

export interface EntryEntityRow {
  entry_id: string;
  entity_id: string;
  role: "mention" | "assignee";
}

export interface SettingRow {
  key: string;
  value: string;
}

/** What `.index.json` holds: derived rows only. */
interface StoreData {
  entities: EntityRow[];
  entries: EntryRow[];
  entry_entities: EntryEntityRow[];
}

/**
 * Settings as stored in `settings.json`: a flat object. Values are strings in
 * memory; a hand-edited non-string (`"aiThinking": true`) is read as its JSON
 * text rather than rejected.
 */
function toSettingValues(obj: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(obj).map(([k, v]) => [
      k,
      typeof v === "string" ? v : JSON.stringify(v),
    ]),
  );
}

// ─── Search snippet helpers ───────────────────────────────────────────────────

/**
 * Escape the three characters that could otherwise turn stored entry text into
 * markup in a snippet. Plain prose is returned byte-for-byte, so the rendered
 * result is unchanged for normal content.
 */
function escapeHtml(text: string): string {
  return text.replace(/[&<>]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;",
  );
}

/**
 * Wrap every case-insensitive literal occurrence of `needle` in `<mark>`.
 *
 * Deliberately index-based rather than `new RegExp(needle, "gi")`: the query
 * comes straight from `GET /api/search?q=…` (and from LLM-authored tool calls
 * in `journal/aiTools.ts`), so a metacharacter like `(` used to throw
 * "Invalid regular expression" out of the handler and answer 500.
 */
function highlightMatches(raw: string, needle: string): string {
  if (!needle) return escapeHtml(raw);
  const hay = raw.toLowerCase();
  const lower = needle.toLowerCase();
  let out = "";
  let pos = 0;
  for (;;) {
    const at = hay.indexOf(lower, pos);
    if (at < 0) break;
    // Keep the original casing of the matched text, like the old regex did.
    out += `${escapeHtml(raw.slice(pos, at))}<mark>${escapeHtml(
      raw.slice(at, at + needle.length),
    )}</mark>`;
    pos = at + needle.length;
  }
  return out + escapeHtml(raw.slice(pos));
}

/**
 * Entry order for lists and search: newest date first, then latest time; an
 * entry without a time comes last on its day.
 */
function newestFirst(a: EntryRow, b: EntryRow): number {
  const dc = b.date.localeCompare(a.date);
  if (dc !== 0) return dc;
  return (b.time ?? "").localeCompare(a.time ?? "");
}

/** An entity as an entry names it. */
type LinkedEntity = EntityRow & { role: "mention" | "assignee" };

/** `rows` with only the first `limit` finished ones. */
function limitFinished(rows: EntryRow[], limit: number): EntryRow[] {
  let finished = 0;
  return rows.filter((row) => row.status !== "finished" || finished++ < limit);
}

// ─── Store ────────────────────────────────────────────────────────────────────

export class Store {
  private data: StoreData = {
    entities: [],
    entries: [],
    entry_entities: [],
  };
  private settings: Record<string, string> = {};
  /**
   * Set while `settings.json` exists but cannot be read: reads fall back to
   * the defaults, writes throw it, and every access retries the file so a
   * repair is picked up without a restart.
   */
  private settingsError: UnreadableDataFileError | null = null;
  /** Same directory as `.index.json` — set at `initStore` / bootstrap. */
  private readonly rootDir: string;
  private indexPath: string;
  private readonly settingsPath: string;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(dataDir: string) {
    this.rootDir = dataDir;
    this.indexPath = path.join(dataDir, ".index.json");
    this.settingsPath = path.join(dataDir, "settings.json");
    const legacySettings = this.loadIndex();
    this.loadSettings(legacySettings);
  }

  /** Bootstrap data root (folder containing `.index.json`). */
  getRootDir(): string {
    return this.rootDir;
  }

  // ── Persistence ─────────────────────────────────────────────────────────────

  /**
   * Load the cache. An unreadable `.index.json` is **moved aside** and the
   * store starts empty — `rebuildIndex` refills it from the markdown on every
   * start (ADR-0011). It used to be dropped silently and overwritten by the
   * next save, and while settings still lived in it, that wiped them
   * (ORGME-UNREADABLE-OVERWRITE).
   *
   * Returns the settings an index written before `settings.json` existed
   * still carries, for `loadSettings` to adopt once.
   */
  private loadIndex(): SettingRow[] | undefined {
    let parsed: (Partial<StoreData> & { settings?: SettingRow[] }) | undefined;
    try {
      parsed = readJsonFile(this.indexPath, undefined, isJsonObject);
    } catch (e) {
      if (!(e instanceof UnreadableDataFileError)) throw e;
      const aside = `${this.indexPath}.unreadable-${Date.now()}`;
      try {
        fs.renameSync(this.indexPath, aside);
        console.error(
          `[store] .index.json is unreadable; moved it to ${path.basename(aside)} and rebuilding the index from the markdown files`,
          e.cause,
        );
      } catch (renameErr) {
        console.error(
          "[store] .index.json is unreadable and could not be moved aside; rebuilding the index from the markdown files",
          renameErr,
        );
      }
    }
    this.data = {
      entities: parsed?.entities ?? [],
      entries: parsed?.entries ?? [],
      entry_entities: parsed?.entry_entities ?? [],
    };
    return Array.isArray(parsed?.settings) ? parsed.settings : undefined;
  }

  /**
   * Load `settings.json`. When it does not exist yet, adopt the settings an
   * older `.index.json` carried (once) — without that the owner's `meId` would
   * be lost and the next settings save would create a second "me" entity.
   */
  private loadSettings(legacy: SettingRow[] | undefined) {
    try {
      const onDisk = readJsonFile<Record<string, unknown> | undefined>(
        this.settingsPath,
        undefined,
        isJsonObject,
      );
      if (onDisk) {
        this.settings = toSettingValues(onDisk);
        return;
      }
    } catch (e) {
      if (!(e instanceof UnreadableDataFileError)) throw e;
      this.settingsError = e;
      console.error(
        "[store] settings.json is unreadable — running with default settings and refusing to save them until it is repaired",
        e.cause,
      );
      return;
    }
    if (legacy?.length) {
      this.settings = Object.fromEntries(legacy.map((r) => [r.key, r.value]));
      writeJsonFile(this.settingsPath, this.settings, isJsonObject);
      console.log(
        `[store] moved ${legacy.length} settings from .index.json to settings.json`,
      );
      // Rewrite the index without them, so the API key is no longer stored twice.
      this.scheduleSave();
    }
  }

  /** While `settings.json` is unreadable, re-read it: the owner may have repaired it. */
  private retryUnreadableSettings() {
    if (!this.settingsError) return;
    try {
      const onDisk = readJsonFile<Record<string, unknown> | undefined>(
        this.settingsPath,
        undefined,
        isJsonObject,
      );
      this.settings = onDisk ? toSettingValues(onDisk) : {};
      this.settingsError = null;
      console.log("[store] settings.json is readable again");
    } catch {
      /* still unreadable — keep the defaults and the error */
    }
  }

  save() {
    atomicWriteFileSync(this.indexPath, JSON.stringify(this.data, null, 2));
  }

  private scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      // A throw here (ENOSPC, EACCES, missing data dir) is raised from a
      // detached timer, i.e. an uncaughtException that would take the whole
      // server down. Persisting the index is best-effort: log and stay up —
      // the markdown files on disk remain the source of truth and the index
      // is rebuilt from them on the next start.
      try {
        this.save();
      } catch (e) {
        console.error(`[store] Failed to write ${this.indexPath}:`, e);
      }
    }, 500);
  }

  /**
   * Write a pending debounced save immediately (shutdown hook). Never throws —
   * same best-effort contract as the timer body.
   */
  flushPendingSave(): void {
    if (!this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    try {
      this.save();
    } catch (e) {
      console.error(`[store] Failed to flush ${this.indexPath}:`, e);
    }
  }

  // ── Settings ─────────────────────────────────────────────────────────────────

  getSetting(key: string): string | undefined {
    this.retryUnreadableSettings();
    return this.settings[key];
  }

  /**
   * Written through to `settings.json` at once (atomically), not on the
   * index's debounce: settings cannot be rebuilt, so a crash right after a
   * save must not lose them. Throws `UnreadableDataFileError` while the file
   * cannot be read, and leaves both the file and the in-memory value alone.
   */
  setSetting(key: string, value: string) {
    this.retryUnreadableSettings();
    if (this.settingsError) throw this.settingsError;
    const next = { ...this.settings, [key]: value };
    writeJsonFile(this.settingsPath, next, isJsonObject);
    this.settings = next;
  }

  getAllSettings(): SettingRow[] {
    this.retryUnreadableSettings();
    return Object.entries(this.settings).map(([key, value]) => ({
      key,
      value,
    }));
  }

  // ── Entities ─────────────────────────────────────────────────────────────────

  /**
   * Insert or replace an entity row. A plain replace is correct because every
   * field of `EntityRow` is derived from the entity markdown file. Do not
   * add fields here that live only in the index: `rebuildIndex()` reconstructs
   * these rows from disk on every start, so such a field would silently vanish
   * (ADR-0011 decision 6).
   */
  upsertEntity(row: EntityRow) {
    const idx = this.data.entities.findIndex((e) => e.id === row.id);
    if (idx >= 0) this.data.entities[idx] = row;
    else this.data.entities.push(row);
    this.scheduleSave();
  }

  getEntity(id: string): EntityRow | undefined {
    return this.data.entities.find((e) => e.id === id);
  }

  queryEntities(opts: {
    type?: string;
    q?: string;
    deleted?: number;
  }): EntityRow[] {
    let rows = this.data.entities;
    if (opts.deleted !== undefined)
      rows = rows.filter((e) => e.deleted === opts.deleted);
    if (opts.type) rows = rows.filter((e) => e.type === opts.type);
    if (opts.q)
      rows = rows.filter((e) =>
        e.name.toLowerCase().includes(opts.q!.toLowerCase()),
      );
    return rows.slice().sort((a, b) => {
      if (a.type !== b.type) return a.type.localeCompare(b.type);
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
  }

  findEntityByNameType(name: string, type: string): EntityRow | undefined {
    return this.data.entities.find(
      (e) =>
        e.name.toLowerCase() === name.toLowerCase() &&
        e.type === type &&
        e.deleted === 0,
    );
  }

  updateEntity(id: string, patch: Partial<EntityRow>) {
    const idx = this.data.entities.findIndex((e) => e.id === id);
    if (idx >= 0) {
      this.data.entities[idx] = { ...this.data.entities[idx], ...patch };
      this.scheduleSave();
    }
  }

  // ── Entries ──────────────────────────────────────────────────────────────────

  upsertEntry(row: EntryRow) {
    const idx = this.data.entries.findIndex((e) => e.id === row.id);
    if (idx >= 0) this.data.entries[idx] = row;
    else this.data.entries.push(row);
    this.scheduleSave();
  }

  getEntry(id: string): EntryRow | undefined {
    return this.data.entries.find((e) => e.id === id);
  }

  queryEntries(opts: {
    date?: string;
    deadline?: string;
    /** Keeps the entries that are not finished and due on this day or before. */
    dueUntil?: string;
    /** Keeps the entries that are not finished and have a follow-up on this day or before. */
    followUpUntil?: string;
    entityId?: string;
    type?: string;
    status?: string;
    priority?: string;
    complexity?: string;
    deleted?: number;
    limit?: number;
    offset?: number;
    /** Keeps only the newest finished entries, and every other entry. */
    finishedLimit?: number;
  }): EntryRow[] {
    let rows = this.data.entries;

    const deletedFilter = opts.deleted ?? 0;
    rows = rows.filter((e) => e.deleted === deletedFilter);

    const { date } = opts;
    // An event of more days is an entry of each of them.
    if (date)
      rows = rows.filter(
        (e) =>
          e.date === date ||
          (!!e.last_day && e.date < date && date <= e.last_day),
      );
    if (opts.deadline) rows = rows.filter((e) => e.deadline === opts.deadline);
    const { dueUntil, followUpUntil } = opts;
    if (dueUntil)
      rows = rows.filter(
        (e) =>
          e.status !== "finished" && !!e.deadline && e.deadline <= dueUntil,
      );
    if (followUpUntil)
      rows = rows.filter(
        (e) =>
          e.status !== "finished" &&
          !!e.follow_up &&
          e.follow_up <= followUpUntil,
      );
    if (opts.type) rows = rows.filter((e) => e.type === opts.type);
    if (opts.status !== undefined)
      rows = rows.filter((e) => e.status === opts.status);
    if (opts.priority) rows = rows.filter((e) => e.priority === opts.priority);
    if (opts.complexity)
      rows = rows.filter((e) => e.complexity === opts.complexity);

    if (opts.entityId) {
      const ids = new Set(
        this.data.entry_entities
          .filter((ee) => ee.entity_id === opts.entityId)
          .map((ee) => ee.entry_id),
      );
      rows = rows.filter((e) => ids.has(e.id));
    }

    rows = rows.slice().sort(newestFirst);
    if (opts.finishedLimit !== undefined)
      rows = limitFinished(rows, opts.finishedLimit);

    const off = opts.offset ?? 0;
    const lim = opts.limit ?? rows.length;
    return rows.slice(off, off + lim);
  }

  /** Counts the entries that name an entity, without the deleted ones. */
  countEntriesOf(entityId: string): EntityCounts {
    const entries = this.queryEntries({ entityId });
    const tasks = entries.filter((e) => e.type === "task");
    const finished = tasks.filter((e) => e.status === "finished");
    return {
      entries: entries.length,
      openTasks: tasks.length - finished.length,
      finishedTasks: finished.length,
    };
  }

  updateEntry(id: string, patch: Partial<EntryRow>) {
    const idx = this.data.entries.findIndex((e) => e.id === id);
    if (idx >= 0) {
      this.data.entries[idx] = { ...this.data.entries[idx], ...patch };
      this.scheduleSave();
    }
  }

  // Full-text search (simple substring match)
  searchEntries(q: string, type?: string): (EntryRow & { snippet: string })[] {
    const lower = q.toLowerCase();
    let rows = this.data.entries.filter(
      (e) => e.deleted === 0 && e.content.toLowerCase().includes(lower),
    );
    if (type) rows = rows.filter((e) => e.type === type);

    // Newest first before the limit: index order is the order the files were
    // read in, oldest first, so the 50 kept were the oldest
    // (ORGME-SEARCH-ORDER). Date order, no relevance ranking. `rows` is
    // already a copy (`filter`), so sorting it in place is safe.
    rows.sort(newestFirst);

    return rows.slice(0, 50).map((e) => {
      // Build a snippet around the first match
      const idx = e.content.toLowerCase().indexOf(lower);
      const start = Math.max(0, idx - 40);
      const end = Math.min(e.content.length, idx + q.length + 40);
      const raw = e.content.slice(start, end);
      const snippet = highlightMatches(raw, q);
      return {
        ...e,
        snippet:
          (start > 0 ? "…" : "") +
          snippet +
          (end < e.content.length ? "…" : ""),
      };
    });
  }

  // ── Entry-Entity links ───────────────────────────────────────────────────────

  setEntryEntities(entryId: string, links: EntryEntityRow[]) {
    this.data.entry_entities = this.data.entry_entities.filter(
      (ee) => ee.entry_id !== entryId,
    );
    this.data.entry_entities.push(...links);
    this.scheduleSave();
  }

  getEntryEntities(entryId: string): LinkedEntity[] {
    return this.linkedEntities(new Set([entryId])).get(entryId) ?? [];
  }

  /** Each row with its entities. Reads the links once, not once for each row. */
  withEntities<Row extends EntryRow>(rows: Row[]) {
    const linked = this.linkedEntities(new Set(rows.map((row) => row.id)));
    return rows.map((row) => ({ ...row, entities: linked.get(row.id) ?? [] }));
  }

  /** The entities of each of the entries, each entity once for each role. */
  private linkedEntities(entryIds: Set<string>): Map<string, LinkedEntity[]> {
    const entities = new Map(this.data.entities.map((e) => [e.id, e]));
    const linked = new Map<string, LinkedEntity[]>();
    for (const { entry_id, entity_id, role } of this.data.entry_entities) {
      const entity = entryIds.has(entry_id) && entities.get(entity_id);
      if (!entity) continue;
      const ofEntry = linked.get(entry_id) ?? [];
      linked.set(entry_id, ofEntry);
      if (!ofEntry.some((e) => e.id === entity_id && e.role === role))
        ofEntry.push({ ...entity, role });
    }
    return linked;
  }

  // ── Calendar ─────────────────────────────────────────────────────────────────

  queryCalendar(month: string): EntryRow[] {
    const start = `${month}-01`;
    const end = `${month}-31`;
    return this.data.entries.filter((e) => {
      if (e.deleted) return false;
      return (
        (e.type === "event" &&
          e.date <= end &&
          (e.last_day ?? e.date) >= start) ||
        (!!e.deadline && e.deadline >= start && e.deadline <= end) ||
        (!!e.follow_up && e.follow_up >= start && e.follow_up <= end)
      );
    });
  }

  // ── Recycle ──────────────────────────────────────────────────────────────────

  getDeletedEntries(): EntryRow[] {
    return this.data.entries
      .filter((e) => e.deleted === 1)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  getDeletedEntities(): EntityRow[] {
    return this.data.entities
      .filter((e) => e.deleted === 1)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  purgeEntry(id: string) {
    this.data.entries = this.data.entries.filter((e) => e.id !== id);
    this.data.entry_entities = this.data.entry_entities.filter(
      (ee) => ee.entry_id !== id,
    );
    this.scheduleSave();
  }

  purgeEntity(id: string) {
    this.data.entities = this.data.entities.filter((e) => e.id !== id);
    this.data.entry_entities = this.data.entry_entities.filter(
      (ee) => ee.entity_id !== id,
    );
    this.scheduleSave();
  }

  // ── Orphan pruning (file deleted behind our back) ────────────────────────────

  /** Distinct `file_path` values currently recorded on entry rows. */
  entryFilePaths(): string[] {
    return [...new Set(this.data.entries.map((e) => e.file_path))];
  }

  /** Distinct `file_path` values currently recorded on entity rows. */
  entityFilePaths(): string[] {
    return [...new Set(this.data.entities.map((e) => e.file_path))];
  }

  /**
   * Hard-remove every entry row indexed from `filePath` (plus its entity
   * links). Keyed on `file_path`, so a note that merely moved — and was
   * already re-indexed under its new path — is untouched. Returns the count.
   */
  purgeEntriesForFile(filePath: string): number {
    const doomed = this.data.entries.filter((e) => e.file_path === filePath);
    if (doomed.length === 0) return 0;
    const ids = new Set(doomed.map((e) => e.id));
    this.data.entries = this.data.entries.filter((e) => !ids.has(e.id));
    this.data.entry_entities = this.data.entry_entities.filter(
      (ee) => !ids.has(ee.entry_id),
    );
    this.scheduleSave();
    return doomed.length;
  }

  /**
   * Hard-remove the entry rows indexed from `filePath` whose id is not in
   * `keepIds` (plus their entity links): the blocks the file no longer has
   * (ORGME-JOURNAL-GHOST-ENTRY). Returns the count.
   */
  purgeEntriesMissingFromFile(filePath: string, keepIds: Set<string>): number {
    const ids = new Set(
      this.data.entries
        .filter((e) => e.file_path === filePath && !keepIds.has(e.id))
        .map((e) => e.id),
    );
    if (ids.size === 0) return 0;
    this.data.entries = this.data.entries.filter((e) => !ids.has(e.id));
    this.data.entry_entities = this.data.entry_entities.filter(
      (ee) => !ids.has(ee.entry_id),
    );
    this.scheduleSave();
    return ids.size;
  }

  /** `purgeEntriesForFile` for entity rows (drops their links too). */
  purgeEntitiesForFile(filePath: string): number {
    const doomed = this.data.entities.filter((e) => e.file_path === filePath);
    if (doomed.length === 0) return 0;
    const ids = new Set(doomed.map((e) => e.id));
    this.data.entities = this.data.entities.filter((e) => !ids.has(e.id));
    this.data.entry_entities = this.data.entry_entities.filter(
      (ee) => !ids.has(ee.entity_id),
    );
    this.scheduleSave();
    return doomed.length;
  }
}

// ─── Singleton ────────────────────────────────────────────────────────────────

let _store: Store | null = null;

export function getStore(): Store {
  if (_store) return _store;
  throw new Error("Store not initialized. Call initStore() first.");
}

export function initStore(dataDir: string): Store {
  _store = new Store(dataDir);
  return _store;
}
