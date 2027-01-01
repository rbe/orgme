import type { Entry, SubsystemTimelineItem } from "../../core/lib/api.ts";

export interface TimelineDay {
  date: string;
  entries: Entry[];
  items: SubsystemTimelineItem[];
}

/** The entries and the records of the subsystems by day, newest day first. */
export function timelineDays(
  entries: readonly Entry[],
  items: readonly SubsystemTimelineItem[],
): TimelineDay[] {
  const dates = new Set([...entries, ...items].map(({ date }) => date));
  return [...dates]
    .sort((a, b) => b.localeCompare(a))
    .map((date) => ({
      date,
      entries: entries.filter((e) => e.date === date),
      items: items.filter((i) => i.date === date),
    }));
}
