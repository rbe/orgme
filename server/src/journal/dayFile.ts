/** The path of a day file, and the names that an entry takes along to another. */

import path from "path";
import type { ParsedJournalEntry } from "./markdown.ts";

const JOURNAL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a well-formed `YYYY-MM-DD` journal date (guards `journalPath`). */
export function isValidJournalDate(date: unknown): date is string {
  return typeof date === "string" && JOURNAL_DATE_RE.test(date);
}

export function journalPath(dataDir: string, date: string) {
  if (!isValidJournalDate(date)) {
    throw new Error(`Invalid journal date: ${date}`);
  }
  const year = date.slice(0, 4);
  return path.join(dataDir, "journal", year, `${date}.md`);
}

/** The refs `entry` resolves names through: its assignees and the @/# names in its text. */
export function refsUsedBy(
  entry: ParsedJournalEntry,
  refs: Record<string, string>,
): Record<string, string> {
  // Without their case, as the index links them.
  const assignees = (entry.meta.assigneeNames ?? []).join("\n").toLowerCase();
  const text = `${assignees}\n${entry.content.toLowerCase()}`;
  return Object.fromEntries(
    Object.entries(refs).filter(([name]) => text.includes(name.toLowerCase())),
  );
}
