import {
  isWholeDays,
  readEventLength,
} from "../../../../shared/src/journal/eventLength.ts";
import type { Entry } from "../../core/lib/api.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { ENTRY_CARD_TEXTS } from "../lib/entryCardTexts.ts";
import { eventTimeText } from "../lib/eventTimeText.ts";

/** What the editor of an event shows beside the date. */
export interface EventDraft {
  wholeDays: boolean;
  time: string;
  /** Minutes, or days for whole days. Empty when the length is not known. */
  length: string;
}

export function eventDraftOf(entry: Entry): EventDraft {
  return {
    wholeDays: isWholeDays(entry.duration),
    time: entry.time ?? "",
    length: String(readEventLength(entry.duration)?.count ?? ""),
  };
}

/** Only the fields that the owner changed, as `PUT /api/entries/:id` takes them. */
export function eventChanges(
  entry: Entry,
  draft: EventDraft,
): { time?: string; duration?: string } {
  const stored = eventDraftOf(entry);
  const changes: { time?: string; duration?: string } = {};
  if (!draft.wholeDays && draft.time && draft.time !== stored.time)
    changes.time = draft.time;
  if (draft.wholeDays !== stored.wholeDays || draft.length !== stored.length) {
    // Whole days without a number are one day. No minutes are no length.
    changes.duration = draft.wholeDays
      ? `${draft.length || 1}d`
      : draft.length && `${draft.length}m`;
  }
  return changes;
}

/** Time, length, and place of an event on its card. */
export function EventMeta({ entry }: { entry: Entry }) {
  const t = useTexts(ENTRY_CARD_TEXTS);
  const language = useLanguage();
  const when = eventTimeText(
    {
      date: entry.date,
      time: entry.time,
      length: entry.duration,
      lastDay: entry.last_day,
    },
    t,
    language,
  );
  return (
    <>
      {when && <span className="ec-meta-time">{when}</span>}
      {entry.location && (
        <span className="ec-meta-place">{entry.location}</span>
      )}
    </>
  );
}

export function EventEditFields({
  entry,
  draft,
  onChange,
}: {
  entry: Entry;
  draft: EventDraft;
  onChange: (draft: EventDraft) => void;
}) {
  const t = useTexts(ENTRY_CARD_TEXTS);
  const stored = eventDraftOf(entry);
  return (
    <>
      <label className="ec-event-field ec-event-check">
        <input
          type="checkbox"
          checked={draft.wholeDays}
          onChange={(e) => {
            // Minutes are no number of days, so the length does not carry over.
            const wholeDays = e.target.checked;
            const length = wholeDays === stored.wholeDays ? stored.length : "";
            onChange({ ...draft, wholeDays, length });
          }}
        />
        {t("wholeDays")}
      </label>
      {!draft.wholeDays && (
        <label className="ec-event-field">
          <span className="ec-lbl">{t("startTime")}</span>
          <input
            type="time"
            value={draft.time}
            onChange={(e) => onChange({ ...draft, time: e.target.value })}
            className="ec-date-inp"
          />
        </label>
      )}
      <label className="ec-event-field">
        <span className="ec-lbl">
          {t(draft.wholeDays ? "lengthDays" : "lengthMinutes")}
        </span>
        <input
          type="number"
          min={1}
          step={1}
          value={draft.length}
          onChange={(e) => onChange({ ...draft, length: e.target.value })}
          className="ec-date-inp ec-length-inp"
        />
      </label>
    </>
  );
}
