/**
 * The text of an event entry and the title and notes of an event at iCloud
 * (ADR-2027-01-01-rs6 rule 3).
 */

import type { SyncedEvent } from "../../../../shared/src/calendar/icloudTypes.ts";

const MARKER_RE = /^(?:event:\s*)+/i;
const NO_TITLE = "Ohne Titel";

type EventText = Pick<SyncedEvent, "title" | "notes">;

/**
 * Title and notes in the one form in which both sides are compared. An entry
 * has no title of more lines and no blank lines at its end.
 */
export function plainEventText(title: string, notes: string): EventText {
  const line = title.replace(/\s+/g, " ").trim().replace(MARKER_RE, "");
  const text = notes.replace(/\r\n?/g, "\n").trim();
  return { title: line || NO_TITLE, notes: text };
}

export function eventTextOf(content: string): EventText {
  const text = content.trim().replace(MARKER_RE, "");
  const [title, ...notes] = text.split(/\r?\n/);
  return plainEventText(title, notes.join("\n"));
}

/** The text of the entry. It keeps the marker `event:` of the text before. */
export function entryContentOf(
  { title, notes }: EventText,
  before = "",
): string {
  const marker = MARKER_RE.test(before.trim()) ? "event: " : "";
  return `${marker}${title}${notes && `\n\n${notes}`}`;
}
