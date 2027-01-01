/**
 * The event entries of the day files, as the calendar sync reads and writes
 * them (ADR-2027-01-01-rs6). Each call reads the day file again, so a write
 * never brings back an older text of the entry.
 */

import { getStore } from "../core/store.ts";
import type { SyncedEvent } from "../../../shared/src/calendar/icloudTypes.ts";
import {
  isEventLength,
  isWholeDays,
} from "../../../shared/src/journal/eventLength.ts";
import { getSettings } from "../settings/settings.ts";
import { entryContentOf, eventTextOf } from "../calendar/icloud/eventText.ts";
import { journalPath, refsUsedBy } from "./dayFile.ts";
import { indexJournalFile } from "./indexer.ts";
import {
  readJournalFile,
  upsertJournalEntry,
  type ParsedJournal,
  type ParsedJournalEntry,
} from "./markdown.ts";
import { saveChangedEntry } from "./saveEntry.ts";

export type EventEntry =
  | { kind: "event"; event: SyncedEvent; location: string | null }
  /** A note or a task. */
  | { kind: "other" }
  | { kind: "deleted" }
  | { kind: "missing" };

/** The head of a day file names another day than the name of the file. */
class DayFileDateError extends Error {
  constructor() {
    super("The date in the head of a day file is not the date of its name");
    this.name = "DayFileDateError";
  }
}

interface FoundEntry {
  journal: ParsedJournal;
  entry: ParsedJournalEntry;
}

function findEntry(id: string): FoundEntry | null {
  const row = getStore().getEntry(id);
  if (!row) return null;
  const journal = readJournalFile(row.file_path);
  // A write goes to the file of this date, which would be another file.
  if (row.file_path !== journalPath(getSettings().dataDir, journal.date))
    throw new DayFileDateError();
  const entry = journal.entries.find(({ meta }) => meta.id === id);
  return entry ? { journal, entry } : null;
}

export function readEventEntry(id: string): EventEntry {
  const found = findEntry(id);
  if (!found) return { kind: "missing" };
  const { meta, content } = found.entry;
  if (meta.deleted) return { kind: "deleted" };
  if (meta.type !== "event") return { kind: "other" };
  const known = isEventLength(meta.duration) ? meta.duration : null;
  const length = known ?? (meta.time ? null : "1d");
  return {
    kind: "event",
    event: {
      ...eventTextOf(content),
      date: found.journal.date,
      time: isWholeDays(length) ? "00:00" : (meta.time ?? "00:00"),
      length,
    },
    location: meta.location ?? null,
  };
}

/** The refs of a new text: the persons and topics that it names with @ or #. */
function refsOfText(entry: ParsedJournalEntry): Record<string, string> {
  const known = getStore()
    .queryEntities({ deleted: 0 })
    .map(({ type, name, id }) => [
      `${type === "person" ? "@" : "#"}${name}`,
      id,
    ]);
  return refsUsedBy(entry, Object.fromEntries(known));
}

function addEventEntry(
  id: string,
  event: SyncedEvent,
  location: string | null,
): void {
  const entry: ParsedJournalEntry = {
    meta: {
      id,
      type: "event",
      time: event.time,
      duration: event.length ?? undefined,
      location: location ?? undefined,
      status: "open",
    },
    content: entryContentOf(event),
  };
  const file = journalPath(getSettings().dataDir, event.date);
  upsertJournalEntry(file, event.date, entry, refsOfText(entry));
  indexJournalFile(file);
}

/**
 * Makes the entry `id` the given event: a new entry, or a change that keeps
 * every other field, such as its priority. A deleted entry comes back.
 */
export function writeEventEntry(
  id: string,
  event: SyncedEvent,
  location: string | null,
): void {
  const found = findEntry(id);
  if (!found) return addEventEntry(id, event, location);
  const { journal, entry } = found;
  Object.assign(entry.meta, {
    type: "event",
    time: event.time,
    duration: event.length ?? undefined,
    location: location ?? undefined,
    deleted: false,
  });
  entry.content = entryContentOf(event, entry.content);
  journal.refs = { ...refsOfText(entry), ...journal.refs };
  saveChangedEntry(getSettings().dataDir, journal, entry, event.date);
}

/** Moves the entry to the recycle bin. */
export function trashEventEntry(id: string): void {
  const found = findEntry(id);
  if (!found) return;
  found.entry.meta.deleted = true;
  const { journal, entry } = found;
  saveChangedEntry(getSettings().dataDir, journal, entry, journal.date);
}

/** The ids of the events that start from `from` to `to`, without deleted ones. */
export function eventEntryIds(from: string, to: string): string[] {
  return getStore()
    .queryEntries({ type: "event" })
    .filter(({ date }) => date >= from && date <= to)
    .map(({ id }) => id);
}
