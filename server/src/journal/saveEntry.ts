/** Writes a changed entry back, into the day file of its date. */

import { getStore } from "../core/store.ts";
import { journalPath, refsUsedBy } from "./dayFile.ts";
import { indexJournalFile } from "./indexer.ts";
import {
  upsertJournalEntry,
  writeJournalFile,
  type ParsedJournal,
  type ParsedJournalEntry,
} from "./markdown.ts";

/**
 * Saves `journal`, the day file that holds the changed `entry`. With another
 * `date` the entry moves. The target is written first, so a failure leaves the
 * entry where it was rather than in neither file, and the refs its assignees
 * and mentions resolve through go with it (ORGME-MARKDOWN-ROUNDTRIP).
 */
export function saveChangedEntry(
  dataDir: string,
  journal: ParsedJournal,
  entry: ParsedJournalEntry,
  date: string,
): void {
  const oldFilePath = journalPath(dataDir, journal.date);
  const newFilePath = journalPath(dataDir, date);
  if (newFilePath !== oldFilePath) {
    upsertJournalEntry(
      newFilePath,
      date,
      entry,
      refsUsedBy(entry, journal.refs),
    );
    journal.entries = journal.entries.filter((e) => e !== entry);
  }
  writeJournalFile(oldFilePath, journal);
  indexJournalFile(oldFilePath);
  if (newFilePath !== oldFilePath) indexJournalFile(newFilePath);
  getStore().save();
}
