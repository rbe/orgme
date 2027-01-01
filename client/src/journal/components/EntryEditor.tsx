import { useMemo, useRef, useState, type RefObject } from "react";
import { Sparkles } from "lucide-react";
import { leaveWhenStored, useAutosave, type Autosave } from "@rbe/orgme-ui";
import { NoteAgentChat } from "../../ai/components/NoteAgentChat.tsx";
import { CloseButtons, SaveLine } from "../../core/components/SaveLine.tsx";
import type { Entry } from "../../core/lib/api.ts";
import { useTexts } from "../../core/lib/language.ts";
import { isWholeDate } from "../../core/lib/wholeDate.ts";
import { ENTRY_CARD_TEXTS } from "../lib/entryCardTexts.ts";
import { typeAfterEdit } from "../lib/entryType.ts";
import { useEntryWrite } from "../lib/useEntryWrite.ts";
import {
  EventEditFields,
  eventChanges,
  eventDraftOf,
  eventErrors,
  type EventErrors,
} from "./EventFields.tsx";
import { NoteEditor, type NoteEditorHandle } from "./NoteEditor/index.tsx";

/** What the browser holds in an input and cannot read, so that its value is empty. */
function useUnreadable() {
  const timeRef = useRef<HTMLInputElement>(null);
  const lengthRef = useRef<HTMLInputElement>(null);
  const [unreadable, setUnreadable] = useState({ time: false, length: false });
  const check = () => {
    const time = !!timeRef.current?.validity.badInput;
    const length = !!lengthRef.current?.validity.badInput;
    setUnreadable((now) =>
      now.time === time && now.length === length ? now : { time, length },
    );
  };
  return { timeRef, lengthRef, unreadable, check };
}

/** The draft of an open entry, and why it cannot be stored. */
function useEntryDraft(entry: Entry) {
  const [opened] = useState(entry);
  const [content, setContent] = useState(entry.content);
  const [date, setDate] = useState(entry.date);
  const [event, setEvent] = useState(() => eventDraftOf(entry));
  const inputs = useUnreadable();
  const writing = useEntryWrite(entry);
  const isEvent = opened.type === "event";
  const errors: EventErrors = isEvent
    ? eventErrors({ ...opened, ...writing.stored }, event, inputs.unreadable)
    : {};
  const problem = writing.isChangedElsewhere
    ? ("changedMeanwhile" as const)
    : !isWholeDate(date)
      ? ("dateMissing" as const)
      : !content.trim() && opened.content.trim()
        ? ("textMissing" as const)
        : (errors.time ?? errors.length);
  const { time, duration } = opened;
  const fields = {
    ...{ content, date, time, duration },
    ...(isEvent && eventChanges(opened, event)),
  };
  return {
    ...{ opened, isEvent, errors, problem, inputs, writing },
    ...{ content, setContent, date, setDate, event, setEvent },
    value: problem ? null : fields,
    typed: { content, date, event, unreadable: inputs.unreadable },
  };
}

interface EntryEditorProps {
  entry: Entry;
  onClose: () => void;
  /** Lets the page around the editor ask whether it may go. */
  saveRef: RefObject<Autosave | null>;
}

/** The open editor of an entry. It stores each change at once. */
export function EntryEditor({ entry, onClose, saveRef }: EntryEditorProps) {
  const t = useTexts(ENTRY_CARD_TEXTS);
  const draft = useEntryDraft(entry);
  const { opened, content, problem, writing, inputs } = draft;
  const [agentOpen, setAgentOpen] = useState(false);
  const editor = useRef<NoteEditorHandle>(null);
  const save = useAutosave(draft.value, writing.write, {
    typed: draft.typed,
    ref: saveRef,
  });
  // The card shows the entry of its list, so the list loads first.
  const close = () => void writing.finish().finally(onClose);
  const nextType = useMemo(
    () =>
      content === opened.content ? entry.type : typeAfterEdit(opened, content),
    [entry, opened, content],
  );

  return (
    // Chromium sends only key events while the keyboard empties a time part by part.
    <div onBlur={save.onBlur} onInput={inputs.check} onKeyUp={inputs.check}>
      <NoteEditor
        ref={editor}
        initialContent={opened.content}
        onClose={() => void leaveWhenStored(save, close)}
        onContentChange={draft.setContent}
      />
      {nextType !== entry.type && (
        <p className="ec-warn-type">
          ↳ {t("typeWillChange", { type: t(nextType) })}
        </p>
      )}
      {agentOpen && (
        <NoteAgentChat
          entryId={entry.id}
          entryType={entry.type}
          draftContent={content}
          onApplyContent={(answer) => {
            draft.setContent(answer);
            editor.current?.setContent(answer);
          }}
          onClose={() => setAgentOpen(false)}
        />
      )}
      <div className="ec-edit-row">
        <div className="ec-edit-left">
          <span className="ec-lbl">{t("date")}</span>
          <input
            type="date"
            aria-label={t("date")}
            value={draft.date}
            onChange={(e) => draft.setDate(e.target.value)}
            className="ec-date-inp"
          />
          {draft.isEvent && (
            <EventEditFields
              entry={opened}
              draft={draft.event}
              errors={draft.errors}
              timeRef={inputs.timeRef}
              lengthRef={inputs.lengthRef}
              onChange={draft.setEvent}
            />
          )}
          <button
            type="button"
            onClick={() => setAgentOpen((open) => !open)}
            aria-label={t("toggleAgent")}
            title={t("agentHint")}
            className={`ec-toggle-agent ${agentOpen ? "ec-toggle-agent--open" : ""}`}
          >
            <Sparkles size={11} aria-hidden="true" />
            Agent
          </button>
        </div>
        <div className="ec-edit-actions">
          <CloseButtons save={save} onDone={close} />
        </div>
      </div>
      {writing.isChangedElsewhere && (
        <p className="ec-field-error" role="alert">
          {t("changedMeanwhile")}
        </p>
      )}
      <SaveLine
        save={save}
        invalid={
          problem && problem !== "changedMeanwhile"
            ? t("notStored", { reason: t(problem) })
            : ""
        }
      />
    </div>
  );
}
