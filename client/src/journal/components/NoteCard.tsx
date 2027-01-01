import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Pencil, Sparkles } from "lucide-react";
import { Btn } from "@rbe/orgme-ui";
import { NoteAgentChat } from "../../ai/components/NoteAgentChat.tsx";
import { api, type Entry } from "../../core/lib/api.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { formatDate } from "../../../../shared/src/journal/journalDates.ts";
import { NOTE_TEXTS } from "../lib/noteTexts.ts";
import { MarkdownDisplay } from "./NoteEditor/MarkdownDisplay.tsx";
import { NoteEditor, type NoteEditorHandle } from "./NoteEditor/index.tsx";

const stopClick = (e: MouseEvent) => e.stopPropagation();

function useSaveNote(id: string, onSaved: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (content: string) => api.entries.update(id, { content }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["entries", "notes"] });
      // The server reads the type from the text again (PUT /api/entries/:id),
      // so a note that now starts with "event: …" becomes an event.
      void qc.invalidateQueries({ queryKey: ["calendar"] });
      onSaved();
    },
  });
}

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

/** One note: a few lines, in full after a click, and the editor after a second one. */
export function NoteCard({ note }: { note: Entry }) {
  const t = useTexts(NOTE_TEXTS);
  const language = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.content);
  const [agentOpen, setAgentOpen] = useState(false);
  const editor = useRef<NoteEditorHandle>(null);
  const save = useSaveNote(note.id, () => setEditing(false));

  const tools = useFocusAfterEdit(editing);

  const date = formatDate(note.date, language);

  function collapse() {
    setExpanded(false);
    setEditing(false);
    setAgentOpen(false);
  }

  function edit() {
    setDraft(note.content);
    setEditing(true);
  }

  function takeAnswer(content: string) {
    setDraft(content);
    if (editing) editor.current?.setContent(content);
    else setEditing(true);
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
            if (expanded) collapse();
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
        <div className="note-card-edit" onClick={stopClick}>
          <NoteEditor
            ref={editor}
            initialContent={draft}
            onSave={(content) => save.mutate(content)}
            onCancel={() => setEditing(false)}
            onContentChange={setDraft}
          />
          <div className="note-card-actions">
            <Btn
              variant="secondary"
              size="sm"
              onClick={() => setEditing(false)}
            >
              {t("cancel")}
            </Btn>
            <Btn
              size="sm"
              disabled={save.isPending}
              onClick={() => editor.current?.triggerSave()}
            >
              {t(save.isPending ? "saving" : "save")}
            </Btn>
          </div>
        </div>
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
