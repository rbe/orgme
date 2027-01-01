import {
  endTimeOf,
  isWholeDays,
} from "../../../../shared/src/journal/eventLength.ts";
import { formatDate } from "../../../../shared/src/journal/journalDates.ts";
import type { Language, Translate } from "../../core/lib/language.ts";

interface EventTime {
  date: string;
  time: string | null;
  length: string | null;
  lastDay: string | null;
}

/**
 * When an event is: `09:00–10:30`, `09:00`, or "all day", with the last day
 * when it is another one. Empty when nothing is known.
 */
export function eventTimeText(
  event: EventTime,
  t: Translate<"allDay" | "until">,
  language: Language,
): string {
  const end = endTimeOf(event.time, event.length);
  const time = isWholeDays(event.length)
    ? t("allDay")
    : [event.time, end].filter(Boolean).join("–");
  if (!event.lastDay || event.lastDay === event.date) return time;
  const until = t("until", { date: formatDate(event.lastDay, language) });
  return [time, until].filter(Boolean).join(", ");
}
