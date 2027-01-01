import type { Entry, EntryType } from "../../core/lib/api.ts";

const TASK_RE = /^[-*]?\s*\[[ xX]?\]/m;
const TODO_RE = /^todo:/im;
const EVENT_RE = /^event:/im;

function detectType(content: string): EntryType {
  if (EVENT_RE.test(content)) return "event";
  if (TASK_RE.test(content) || TODO_RE.test(content)) return "task";
  return "note";
}

/** The type that the text of an entry gives it, as the server reads it. */
export function typeAfterEdit(
  entry: Pick<Entry, "type" | "repeat">,
  content: string,
): EntryType {
  // Only the type button ends an event (ADR-2027-01-01-rs6 rule 3).
  if (entry.type === "event") return "event";
  const detected = detectType(content);
  // The server keeps a repeating task a task without a marker in its text.
  return detected === "note" && entry.repeat ? "task" : detected;
}
