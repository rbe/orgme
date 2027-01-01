/**
 * Repeating tasks (ADR-2027-01-01-6ey). The newest task of a repetition holds
 * its rule. When its next date comes, OrgMe writes the next task and the rule
 * moves there, in any status of the older task.
 */

import { v5 as uuidv5 } from "uuid";
import {
  isRepeatRule,
  moveWithDeadline,
  nextDeadline,
  plainRepeatRule,
} from "../../../shared/src/journal/repeatRule.ts";
import { isDateKey, localDateKey } from "../../../shared/src/kernel/dateKey.ts";
import { getStore, type EntryRow } from "../core/store.ts";
import { getSettings } from "../settings/settings.ts";
import { journalPath, refsUsedBy } from "./dayFile.ts";
import { indexJournalFile } from "./indexer.ts";
import {
  readJournalFile,
  upsertJournalEntry,
  writeJournalFile,
  type EntryMeta,
  type ParsedJournalEntry,
} from "./markdown.ts";

/**
 * The most tasks that one repetition adds at once. A daily task with a
 * mistyped year would otherwise write thousands. The newest dates stay.
 */
const MAX_DUE_TASKS = 31;

const DAY_CHECK_MS = 60_000;

/** Any fixed UUID: the id of a next task comes from it and the older id. */
const NEXT_TASK_NAMESPACE = "5b0f3c52-8f0e-4c55-9d0b-6a3f0a7c1e42";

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
    if (before.type === "task") meta.repeat = undefined;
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

type NextDate = NonNullable<ReturnType<typeof nextDeadline>>;

/** The dates of `rule` after `deadline`, until `today`, oldest first. */
function dueDates(deadline: string, rule: string, today: string): NextDate[] {
  const dates: NextDate[] = [];
  let next = nextDeadline(deadline, rule);
  while (next && isDateKey(next.deadline) && next.deadline <= today) {
    dates.push(next);
    next = nextDeadline(next.deadline, next.repeat);
  }
  return dates.slice(-MAX_DUE_TASKS);
}

/** The task for `next`, as a copy of the older `task`. */
function nextTaskOf(
  task: ParsedJournalEntry,
  next: NextDate,
  id: string,
): ParsedJournalEntry {
  const { deadline = next.deadline, follow_up } = task.meta;
  return {
    meta: {
      ...task.meta,
      id,
      status: "open",
      deadline: next.deadline,
      repeat: next.repeat,
      follow_up: movedFollowUp(follow_up, deadline, next.deadline),
    },
    content: withEmptyBoxes(task.content),
  };
}

/** Writes `rule` into the heading of an entry. No rule ends its repetition. */
function writeRule(row: EntryRow, rule: string | undefined): void {
  const journal = readJournalFile(row.file_path);
  const entry = journal.entries.find(({ meta }) => meta.id === row.id);
  if (!entry) return;
  entry.meta.repeat = rule;
  writeJournalFile(row.file_path, journal);
  indexJournalFile(row.file_path);
}

/** Writes the task for `next` into the day file of its deadline. */
function writeNextTask(row: EntryRow, next: NextDate, id: string): void {
  const journal = readJournalFile(row.file_path);
  const task = journal.entries.find(({ meta }) => meta.id === row.id);
  if (!task) return;
  const file = journalPath(getSettings().dataDir, next.deadline);
  const nextTask = nextTaskOf(task, next, id);
  const refs = refsUsedBy(nextTask, journal.refs);
  upsertJournalEntry(file, next.deadline, nextTask, refs);
  indexJournalFile(file);
}

/**
 * The id of the task for `deadline` after `row`. It comes from both, so a run
 * after a stop finds the task that it wrote. A task that the owner deleted or
 * turned into a note leaves its id, and the next one is free.
 */
function nextTaskId(row: EntryRow, deadline: string): string {
  const store = getStore();
  for (let attempt = 0; ; attempt++) {
    const name = `${row.id} ${deadline} ${attempt}`;
    const id = uuidv5(name, NEXT_TASK_NAMESPACE);
    const known = store.getEntry(id);
    const isNextTask =
      known?.deleted === 0 &&
      known.type === "task" &&
      known.deadline === deadline;
    if (!known || isNextTask) return id;
  }
}

/**
 * Moves the repetition of `row` to its task for `next`, and returns that task.
 * The next task is written first, so a failure between the two writes does
 * not end the repetition.
 */
function moveRepetition(row: EntryRow, next: NextDate): EntryRow | undefined {
  const store = getStore();
  const id = nextTaskId(row, next.deadline);
  const known = store.getEntry(id);
  if (known) writeRule(known, next.repeat);
  else writeNextTask(row, next, id);
  writeRule(row, undefined);
  return store.getEntry(id);
}

function addDueTasksOf(row: EntryRow, today: string): void {
  if (!row.repeat || !isDateKey(row.deadline)) return;
  let holder: EntryRow | undefined = row;
  for (const next of dueDates(row.deadline, row.repeat, today)) {
    if (!holder) return;
    holder = moveRepetition(holder, next);
  }
}

/**
 * Writes each task of a repetition whose date is `today` or before. A day file
 * that cannot be read or written stops only its own repetition, until the next
 * day or the next start.
 */
export function addDueTasks(today: string): void {
  const rows = getStore()
    .queryEntries({ type: "task" })
    .filter((row) => row.repeat);
  for (const row of rows) {
    try {
      addDueTasksOf(row, today);
    } catch (err) {
      console.error(`[repeat] No next task for the entry ${row.id}:`, err);
    }
  }
}

/** Adds the due tasks now, and again at each new day while the server runs. */
export function startRepeatingTasks(): NodeJS.Timeout {
  let checkedDay = "";
  const checkDay = () => {
    const today = localDateKey();
    if (today === checkedDay) return;
    checkedDay = today;
    addDueTasks(today);
  };
  checkDay();
  return setInterval(checkDay, DAY_CHECK_MS).unref();
}
