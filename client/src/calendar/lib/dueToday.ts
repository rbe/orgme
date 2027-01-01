import { api, type Entry } from "../../core/lib/api.ts";
import { addDaysToKey } from "../../../../shared/src/kernel/dateKey.ts";

/** What waits for the owner on one day. An entry stands in one list only. */
export interface DueEntries {
  /** Only tasks: a note or an event has no way to be finished. */
  overdue: Entry[];
  dueToday: Entry[];
  /** The follow-up is on this day or earlier. */
  followUps: Entry[];
}

/** The entries that are not among the others. */
const without = (entries: Entry[], others: Entry[]) => {
  const ids = new Set(others.map((e) => e.id));
  return entries.filter((e) => !ids.has(e.id));
};

export async function readDueEntries(today: string): Promise<DueEntries> {
  const [overdue, due, followUps] = await Promise.all([
    api.entries.list({ type: "task", dueUntil: addDaysToKey(today, -1) }),
    api.entries.list({ deadline: today }),
    api.entries.list({ followUpUntil: today }),
  ]);
  const dueToday = due.filter((e) => e.status !== "finished");
  return {
    overdue,
    dueToday,
    followUps: without(followUps, [...overdue, ...dueToday]),
  };
}

/** The read of the page Heute. */
export const dueEntriesQuery = (today: string) => ({
  queryKey: ["entries", "due", today],
  queryFn: () => readDueEntries(today),
});
