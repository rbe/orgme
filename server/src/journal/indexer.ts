/**
 * Rebuilds the in-memory store from all markdown files in dataDir.
 * Called on startup and whenever files change.
 */

import fs from "fs";
import path from "path";
import { getStore, type EntryEntityRow } from "../core/store.ts";
import { UnreadableDataFileError } from "../core/dataFile.ts";
import {
  isEventLength,
  lastDayOf,
} from "../../../shared/src/journal/eventLength.ts";
import { isRepeatRule } from "../../../shared/src/journal/repeatRule.ts";
import { readEntityFile, readJournalFile, type EntryMeta } from "./markdown.ts";

/** True when `filePath` sits inside `root` (both resolved first). */
function isInside(root: string, filePath: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(filePath));
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/**
 * Drop rows whose markdown file has disappeared (deleted in Finder, moved
 * away). Only rows inside `root` are considered, so rows indexed from another
 * data root are never touched; a file that merely moved was already re-indexed
 * under its new `file_path` by the scan above, so its old path is gone from
 * the list by the time we get here.
 */
function pruneMissingFiles(
  root: string,
  listPaths: () => string[],
  purge: (filePath: string) => number,
  label: string,
) {
  let removed = 0;
  for (const filePath of listPaths()) {
    if (!isInside(root, filePath)) continue;
    if (fs.existsSync(filePath)) continue;
    removed += purge(filePath);
  }
  if (removed > 0) {
    console.log(`[indexer] Pruned ${removed} ${label} for deleted files`);
  }
}

export function rebuildIndex(dataDir: string) {
  const entitiesDir = path.join(dataDir, "entities");
  const journalDir = path.join(dataDir, "journal");

  if (fs.existsSync(entitiesDir)) {
    const files = fs.readdirSync(entitiesDir).filter((f) => f.endsWith(".md"));
    for (const file of files) {
      try {
        indexEntityFile(path.join(entitiesDir, file));
      } catch (e) {
        console.warn(`[indexer] Failed to index entity ${file}:`, e);
      }
    }
  }

  if (fs.existsSync(journalDir)) {
    const years = fs.readdirSync(journalDir);
    for (const year of years) {
      const yearPath = path.join(journalDir, year);
      if (!fs.statSync(yearPath).isDirectory()) continue;
      const files = fs.readdirSync(yearPath).filter((f) => f.endsWith(".md"));
      for (const file of files) {
        try {
          indexJournalFile(path.join(yearPath, file));
        } catch (e) {
          console.warn(`[indexer] Failed to index journal ${file}:`, e);
        }
      }
    }
  }

  const store = getStore();
  pruneMissingFiles(
    journalDir,
    () => store.entryFilePaths(),
    (p) => store.purgeEntriesForFile(p),
    "entries",
  );
  pruneMissingFiles(
    entitiesDir,
    () => store.entityFilePaths(),
    (p) => store.purgeEntitiesForFile(p),
    "entities",
  );

  store.save();
}

/**
 * True when a hand-written head has what every entity list needs. YAML reads
 * `name: 2024` as a number and `name: 2026-01-01` as a date.
 */
function isEntityHead(e: { id: unknown; name: unknown; type: unknown }) {
  const isText = (v: unknown) => typeof v === "string" && v !== "";
  return (
    isText(e.id) &&
    isText(e.name) &&
    (e.type === "person" || e.type === "topic")
  );
}

export function indexEntityFile(filePath: string) {
  const store = getStore();
  const e = readEntityFile(filePath);
  if (!isEntityHead(e)) throw new UnreadableDataFileError(filePath, "shape");
  const now = new Date().toISOString();
  store.upsertEntity({
    id: e.id,
    type: e.type,
    name: e.name,
    created_at: e.created,
    updated_at: now,
    deleted: e.deleted ? 1 : 0,
    file_path: filePath,
  });
}

/** What only an event has (ADR-2027-01-01-rs6 rule 4). */
function eventFields(date: string, meta: EntryMeta) {
  if (meta.type !== "event")
    return { duration: null, last_day: null, location: null };
  const duration = isEventLength(meta.duration) ? meta.duration : null;
  const lastDay = lastDayOf(date, meta.time ?? null, duration);
  return {
    duration,
    last_day: lastDay === date ? null : lastDay,
    location: meta.location ?? null,
  };
}

export function indexJournalFile(filePath: string) {
  const store = getStore();
  const journal = readJournalFile(filePath);
  if (!journal.date) return;

  // Names match without their case, as in `findEntityByNameType`.
  const nameToUuid = new Map(
    Object.entries(journal.refs).map(([k, uuid]) => [k.toLowerCase(), uuid]),
  );

  // The file is the source of truth: a block deleted from it (in an editor,
  // or moved to another day by `PUT`) takes its row with it. Upserting only
  // what is found left that row listed and searchable, while every write
  // answered that it was gone from the file (ORGME-JOURNAL-GHOST-ENTRY).
  // An entry moved here from another file is re-added by the loop below.
  store.purgeEntriesMissingFromFile(
    filePath,
    new Set(journal.entries.map((e) => e.meta.id).filter(Boolean)),
  );

  for (const { meta, content } of journal.entries) {
    if (!meta.id) continue;

    const ts = `${journal.date}T${meta.time ?? "00:00"}:00Z`;
    store.upsertEntry({
      id: meta.id,
      date: journal.date,
      time: meta.time ?? null,
      type: meta.type,
      content,
      status: meta.status ?? "open",
      priority: meta.priority ?? null,
      complexity: meta.complexity ?? null,
      deadline: meta.deadline ?? null,
      follow_up: meta.follow_up ?? null,
      repeat:
        meta.type === "task" && isRepeatRule(meta.repeat) ? meta.repeat : null,
      ...eventFields(journal.date, meta),
      deleted: meta.deleted ? 1 : 0,
      created_at: ts,
      updated_at: ts,
      file_path: filePath,
    });

    // Build entity links
    const links: EntryEntityRow[] = [];
    const mentioned = new Set<string>();

    // Assignees
    for (const assigneeName of meta.assigneeNames ?? []) {
      const key = assigneeName.startsWith("@")
        ? assigneeName
        : `@${assigneeName}`;
      const uuid = nameToUuid.get(key.toLowerCase());
      if (!uuid || mentioned.has(`${uuid}:assignee`)) continue;
      mentioned.add(`${uuid}:assignee`);
      links.push({ entry_id: meta.id, entity_id: uuid, role: "assignee" });
    }

    // Mentions from content. Letters and digits of any script: `\w` is ASCII
    // only, so `@Jürgen` looked up `@J` (ORGME-MENTION-UNICODE). Same class
    // as `mentionRe` in `shared/src/journal/captureParser.ts`.
    const mentionRe = /[@#][\p{L}\p{N}_-]+/gu;
    for (const m of content.match(mentionRe) ?? []) {
      const uuid = nameToUuid.get(m.toLowerCase());
      if (!uuid || mentioned.has(`${uuid}:mention`)) continue;
      mentioned.add(`${uuid}:mention`);
      links.push({ entry_id: meta.id, entity_id: uuid, role: "mention" });
    }

    store.setEntryEntities(meta.id, links);
  }
}
