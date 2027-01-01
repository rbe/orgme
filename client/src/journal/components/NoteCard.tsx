import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type Ref,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { ChevronDown, ChevronUp, Pencil, Sparkles } from "lucide-react";
import {
  Btn,
  leaveWhenStored,
  mayLeave,
  useAutosave,
  type Autosave,
} from "@rbe/orgme-ui";
import { NoteAgentChat } from "../../ai/components/NoteAgentChat.tsx";
import { CloseButtons, SaveLine } from "../../core/components/SaveLine.tsx";
import type { Entry } from "../../core/lib/api.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { formatDate } from "../../../../shared/src/journal/journalDates.ts";
import { NOTE_TEXTS } from "../lib/noteTexts.ts";
import { useEntryWrite } from "../lib/useEntryWrite.ts";
import { MarkdownDisplay } from "./NoteEditor/MarkdownDisplay.tsx";
import { NoteEditor, type NoteEditorHandle } from "./NoteEditor/index.tsx";

const stopClick = (e: MouseEvent) => e.stopPropagation();

/** The focus goes to „Bearbeiten“, the first tool, when the editor closes. */
function useFocusAfterEdit(editing: boolean) {
  const tools = useRef<HTMLDivElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing)
      tools.current?.querySelector("button")?.focus();
    wasEditing.current = editing;
  }, [editing]);
  return tools;
}

interface OpenNoteProps {
  note: Entry;
  draft: string;
  setDraft: (content: string) => void;
  editor: Ref<NoteEditorHandle>;
  saveRef: RefObject<Autosave | null>;
  onClose: () => void;
}

/** The open editor of a note. It stores each change at once. */
function OpenNote({
  note,
  draft,
  setDraft,
  editor,
  saveRef,
  onClose,
}: OpenNoteProps) {
  const t = useTexts(NOTE_TEXTS);
  const [opened] = useState(note);
  const { write, refresh, isChangedElsewhere } = useEntryWrite(note);
  const { date, time, duration } = opened;
  const isMissing = !draft.trim() && opened.content.trim() !== "";
  const save = useAutosave(
    isMissing || isChangedElsewhere
      ? null
      : { content: draft, date, time, duration },
    write,
    { typed: draft, ref: saveRef },
  );
  // The card shows the note of its list, so the list loads first.
  const close = () => void refresh().finally(onClose);
  return (
    <div className="note-card-edit" onClick={stopClick} onBlur={save.onBlur}>
      <NoteEditor
        ref={editor}
        initialContent={draft}
        onClose={() => void leaveWhenStored(save, close)}
        onContentChange={setDraft}
      />
      {isChangedElsewhere && (
        <p className="ec-field-error" role="alert">
          {t("changedMeanwhile")}
        </p>
      )}
      <div className="note-card-actions">
        <SaveLine save={save} invalid={isMissing ? t("textMissing") : ""} />
        <CloseButtons save={save} onDone={close} />
      </div>
    </div>
  );
}

/** One note: a few lines, in full after a click, and the editor after a second one. */
export function NoteCard({ note }: { note: Entry }) {
  const t = useTexts(NOTE_TEXTS);
  const language = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.content);
  const [agentOpen, setAgentOpen] = useState(false);
  const editor = useRef<NoteEditorHandle>(null);
  const save = useRef<Autosave | null>(null);

  const tools = useFocusAfterEdit(editing);

  const date = formatDate(note.date, language);

  async function collapse() {
    if (!(await mayLeave(save))) return;
    setExpanded(false);
    setEditing(false);
    setAgentOpen(false);
  }

  function edit() {
    setDraft(note.content);
    setEditing(true);
  }

  function takeAnswer(content: string) {
    // The editor opens with the stored text, so that the answer is a change.
    if (!editing) flushSync(edit);
    setDraft(content);
    editor.current?.setContent(content);
  }

  return (
    <article
      className={expanded ? "note-card" : "note-card note-card--clickable"}
      onClick={() => setExpanded(true)}
    >
      <div className="note-card-head">
        <button
          type="button"
          className="note-card-toggle"
          aria-expanded={expanded}
          aria-label={t(expanded ? "collapse" : "expand", { date })}
          onClick={(e) => {
            stopClick(e);
            if (expanded) void collapse();
            else setExpanded(true);
          }}
        >
          <span aria-hidden="true">{date}</span>
          {expanded ? (
            <ChevronUp size={14} aria-hidden="true" />
          ) : (
            <ChevronDown size={14} aria-hidden="true" />
          )}
        </button>
        {expanded && (
          <div className="note-card-tools" ref={tools} onClick={stopClick}>
            {!editing && (
              <Btn variant="ghost" size="sm" onClick={edit}>
                <Pencil size={12} aria-hidden="true" />
                {t("edit")}
              </Btn>
            )}
            <button
              type="button"
              className="ui-btn ui-btn--ghost ui-btn--sm"
              aria-pressed={agentOpen}
              onClick={() => setAgentOpen((open) => !open)}
            >
              <Sparkles size={12} aria-hidden="true" />
              {t("agent")}
            </button>
          </div>
        )}
      </div>

      {editing ? (
        <OpenNote
          note={note}
          draft={draft}
          setDraft={setDraft}
          editor={editor}
          saveRef={save}
          onClose={() => setEditing(false)}
        />
      ) : (
        <div
          className={
            expanded
              ? "note-card-body note-card-body--expanded"
              : "note-card-body note-card-body--collapsed"
          }
          onClick={expanded ? edit : undefined}
        >
          <MarkdownDisplay content={note.content} entities={note.entities} />
          {!expanded && <div className="note-card-fade" />}
        </div>
      )}

      {agentOpen && (
        <div className="note-card-agent" onClick={stopClick}>
          <NoteAgentChat
            entryId={note.id}
            entryType={note.type}
            draftContent={editing ? draft : undefined}
            onApplyContent={takeAnswer}
            onClose={() => setAgentOpen(false)}
          />
        </div>
      )}
    </article>
  );
}
