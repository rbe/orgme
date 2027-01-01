/**
 * Detect entry type from content.
 * Called on every content update so edits in the markdown file
 * or via the UI are always consistent.
 */

import type { EntryType } from "../../../shared/src/kernel/types.ts";
export type { EntryType };

const TASK_RE = /^[-*]?\s*\[[ xX]?\]/m; // - [ ] or [ ] or - [x] anywhere on a line
const TODO_RE = /^todo:/im;
const EVENT_RE = /^event:/im;

export function detectType(content: string): EntryType {
  if (EVENT_RE.test(content)) return "event";
  if (TASK_RE.test(content) || TODO_RE.test(content)) return "task";
  return "note";
}
