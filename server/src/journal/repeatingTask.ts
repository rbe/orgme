/**
 * Repeating tasks (ADR-2027-01-01-6ey). Only a finish through the API creates
 * the next task: no timer does, and the watcher does not.
 */

import {
  isRepeatRule,
  moveWithDeadline,
  nextDeadline,
  plainRepeatRule,
} from "../../../shared/src/journal/repeatRule.ts";
import { isDateKey } from "../../../shared/src/kernel/dateKey.ts";
import type { EntryMeta, ParsedJournalEntry } from "./markdown.ts";

/** What `PUT /api/entries/:id` says about the repetition. */
interface RepeatChange {
  /** `""` ends the repetition. */
  repeat?: string;
}

/**
 * Brings the rule of `meta` in line with the other fields, after they
 * changed. `before` is the same entry before the change.
 */
export function settleRepeatRule(
  meta: EntryMeta,
  before: EntryMeta,
  { repeat }: RepeatChange,
  today: string,
): void {
  if (meta.type !== "task") {
    if (before.type === "task") {
      meta.repeat = undefined;
      meta.next = undefined;
    }
    return;
  }
  const currentRule = meta.repeat && plainRepeatRule(meta.repeat);
  if (repeat !== undefined && repeat !== currentRule)
    meta.repeat = repeat || undefined;
  if (!isRepeatRule(meta.repeat)) return;
  // A field that is saved again with the same day is no new deadline.
  if (meta.deadline !== before.deadline)
    meta.repeat = plainRepeatRule(meta.repeat);
  if (meta.deadline) return;
  const deadlineRemoved = before.deadline !== undefined && !repeat;
  if (deadlineRemoved) meta.repeat = undefined;
  else meta.deadline = today;
}

/** True when the change finishes a repeating task that has no next task yet. `hasNext` is false when that task is in the recycle bin or gone. */
export function finishesRepetition(
  meta: EntryMeta,
  before: EntryMeta,
  hasNext: boolean,
): boolean {
  return (
    meta.type === "task" &&
    before.status !== "finished" &&
    meta.status === "finished" &&
    isRepeatRule(meta.repeat) &&
    !hasNext
  );
}

/** True when the change opens a finished task that has a next task. */
export function takesFinishBack(meta: EntryMeta, before: EntryMeta): boolean {
  return (
    meta.type === "task" &&
    before.status === "finished" &&
    meta.status !== "finished" &&
    !!meta.next
  );
}

/** The ticked boxes of a checklist are empty again in the next task. */
function withEmptyBoxes(content: string): string {
  return content.replace(/^([ \t]*(?:[-*][ \t]*)?)\[[xX]\]/gm, "$1[ ]");
}

/** A hand-written follow-up that is no date stays as it is. */
function movedFollowUp(
  followUp: string | undefined,
  from: string,
  to: string,
): string | undefined {
  return isDateKey(followUp) ? moveWithDeadline(followUp, from, to) : followUp;
}

/**
 * The task that follows the finished `task`, or `null` when no next deadline
 * can be calculated, as for a hand-written `deadline=soon`.
 */
export function nextTaskOf(
  task: ParsedJournalEntry,
  id: string,
  time: string,
): ParsedJournalEntry | null {
  const { repeat, deadline, follow_up } = task.meta;
  if (!repeat || !isDateKey(deadline)) return null;
  const next = nextDeadline(deadline, repeat);
  if (!next || !isDateKey(next.deadline)) return null;
  return {
    meta: {
      ...task.meta,
      id,
      time,
      status: "open",
      next: undefined,
      deadline: next.deadline,
      repeat: next.repeat,
      follow_up: movedFollowUp(follow_up, deadline, next.deadline),
    },
    content: withEmptyBoxes(task.content),
  };
}
