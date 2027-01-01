import type { Entry } from "../../core/lib/api.ts";

const LEVEL_SCORE: Record<string, number> = { high: 3, medium: 2, low: 1 };

/** A task without a level counts as medium. */
function levelScore(level: string | null): number {
  return LEVEL_SCORE[level ?? ""] ?? 2;
}

/** Weighted shortest job first: the value of a task for its effort. */
function valueForEffort(task: Entry): number {
  return levelScore(task.priority) / levelScore(task.complexity);
}

function byDeadline(a: Entry, b: Entry): number {
  if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
  if (a.deadline) return -1;
  return b.deadline ? 1 : 0;
}

export function sortTodos(todos: Entry[]): Entry[] {
  return [...todos].sort(
    (a, b) => valueForEffort(b) - valueForEffort(a) || byDeadline(a, b),
  );
}
