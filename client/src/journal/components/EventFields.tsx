import {
  isWholeDays,
  readEventLength,
} from "../../../../shared/src/journal/eventLength.ts";
import { useId, type RefObject } from "react";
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

export interface EventErrors {
  time?: "timeMissing" | "timeUnreadable";
  length?: "lengthInvalid";
}

/**
 * What keeps the draft from being saved. `unreadable` says that the browser
 * holds text in the input that it cannot read, so its value is empty.
 */
export function eventErrors(
  entry: Entry,
  draft: EventDraft,
  unreadable: { time: boolean; length: boolean },
): EventErrors {
  const stored = eventDraftOf(entry);
  const errors: EventErrors = {};
  // An entry that never had a time keeps none, until the owner changes that.
  const needsTime = stored.time !== "" || stored.wholeDays;
  if (!draft.wholeDays && unreadable.time) errors.time = "timeUnreadable";
  else if (!draft.wholeDays && !draft.time && needsTime)
    errors.time = "timeMissing";
  // A day file holds six digits at most.
  const whole = /^[1-9]\d{0,5}$/.test(draft.length);
  if (unreadable.length || (draft.length !== "" && !whole))
    errors.length = "lengthInvalid";
  return errors;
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

/** The length of a timed event that had whole days before. */
const DEFAULT_MINUTES = "60";

function lengthAfterSwitch(stored: EventDraft, wholeDays: boolean): string {
  if (wholeDays === stored.wholeDays) return stored.length;
  // Minutes are no number of days, so the length does not carry over.
  return wholeDays ? "" : DEFAULT_MINUTES;
}

function FieldError({ id, text }: { id: string; text: string | null }) {
  if (!text) return null;
  return (
    <span id={id} className="ec-field-error" role="alert">
      {text}
    </span>
  );
}

export function EventEditFields({
  entry,
  draft,
  errors,
  timeRef,
  lengthRef,
  onChange,
}: {
  /** The entry as it was when the editor opened. */
  entry: Entry;
  draft: EventDraft;
  errors: EventErrors;
  timeRef: RefObject<HTMLInputElement | null>;
  lengthRef: RefObject<HTMLInputElement | null>;
  onChange: (draft: EventDraft) => void;
}) {
  const t = useTexts(ENTRY_CARD_TEXTS);
  const stored = eventDraftOf(entry);
  const timeError = useId();
  const lengthError = useId();
  return (
    <>
      <label className="ec-event-field ec-event-check">
        <input
          type="checkbox"
          checked={draft.wholeDays}
          onChange={(e) => {
            const wholeDays = e.target.checked;
            const length = lengthAfterSwitch(stored, wholeDays);
            onChange({ ...draft, wholeDays, length });
          }}
        />
        {t("wholeDays")}
      </label>
      {!draft.wholeDays && (
        <span className="ec-event-value">
          <label className="ec-event-field">
            <span className="ec-lbl">{t("startTime")}</span>
            <input
              ref={timeRef}
              type="time"
              value={draft.time}
              onChange={(e) => onChange({ ...draft, time: e.target.value })}
              aria-invalid={!!errors.time}
              aria-describedby={errors.time ? timeError : undefined}
              className="ec-date-inp"
            />
          </label>
          <FieldError
            id={timeError}
            text={errors.time ? t(errors.time) : null}
          />
        </span>
      )}
      <span className="ec-event-value">
        <label className="ec-event-field">
          <span className="ec-lbl">
            {t(draft.wholeDays ? "lengthDays" : "lengthMinutes")}
          </span>
          <input
            ref={lengthRef}
            type="number"
            min={1}
            step={1}
            value={draft.length}
            onChange={(e) => onChange({ ...draft, length: e.target.value })}
            aria-invalid={!!errors.length}
            aria-describedby={errors.length ? lengthError : undefined}
            className="ec-date-inp ec-length-inp"
          />
        </label>
        <FieldError
          id={lengthError}
          text={errors.length ? t(errors.length) : null}
        />
      </span>
    </>
  );
}
