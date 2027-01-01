import { useState, useRef, useMemo, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  api,
  type Entry,
  type EntryType,
  type Priority,
  type Complexity,
} from "../../core/lib/api.ts";
import { EntityBadge } from "../../entities/components/EntityBadge.tsx";
import {
  formatDate,
  relativeDate,
  todayStr,
} from "../../../../shared/src/journal/journalDates.ts";
import { MENTION_NAME } from "../../../../shared/src/journal/captureParser.ts";
import {
  FileText,
  SquareCheck,
  CalendarDays,
  Check,
  Circle,
  Diamond,
  Clock,
  RefreshCw,
  Pencil,
  Trash2,
  X,
  Sparkles,
  ArrowUpRight,
} from "lucide-react";
import { NoteAgentChat } from "../../ai/components/NoteAgentChat.tsx";
import { NoteEditor, type NoteEditorHandle } from "./NoteEditor/index.tsx";
import { RepeatSelect } from "./RepeatSelect.tsx";
import {
  EventEditFields,
  EventMeta,
  eventChanges,
  eventDraftOf,
  eventErrors,
  type EventErrors,
} from "./EventFields.tsx";
import { MarkdownDisplay } from "./NoteEditor/MarkdownDisplay.tsx";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { ENTRY_CARD_TEXTS } from "../lib/entryCardTexts.ts";
import { stripMarkdown } from "../lib/plainText.ts";

interface Props {
  entry: Entry;
  showDate?: boolean;
  compact?: boolean;
  onExpand?: () => void;
  expandView?: boolean;
}

const TASK_RE = /^[-*]?\s*\[[ xX]?\]/m;
const TODO_RE = /^todo:/im;
const EVENT_RE = /^event:/im;

function detectType(content: string): EntryType {
  if (EVENT_RE.test(content)) return "event";
  if (TASK_RE.test(content) || TODO_RE.test(content)) return "task";
  return "note";
}

const TYPE_ICON: Record<EntryType, ReactNode> = {
  note: <FileText size={14} aria-hidden="true" />,
  task: <SquareCheck size={14} aria-hidden="true" />,
  event: <CalendarDays size={14} aria-hidden="true" />,
};
const TYPE_CYCLE: EntryType[] = ["note", "task", "event"];

const PRIORITY_CYCLE: (Priority | null)[] = [null, "high", "medium", "low"];
const COMPLEXITY_CYCLE: (Complexity | null)[] = [null, "low", "medium", "high"];

/** True when a field that the editor writes differs from the opened entry. */
function changedSince(opened: Entry, entry: Entry): boolean {
  return (["content", "date", "time", "duration"] as const).some(
    (field) => opened[field] !== entry[field],
  );
}

function levelBtnClass(v: string | null): string {
  if (v === "high") return "ec-lvl ec-lvl--high";
  if (v === "medium") return "ec-lvl ec-lvl--medium";
  if (v === "low") return "ec-lvl ec-lvl--low";
  return "ec-lvl ec-lvl--empty";
}

function rootBorderClass(type: EntryType, isOverdue: boolean): string {
  if (isOverdue) return "ec-root--border-overdue";
  if (type === "task") return "ec-root--border-task";
  if (type === "event") return "ec-root--border-event";
  return "ec-root--border-note";
}

function typeBtnClass(type: EntryType): string {
  if (type === "note") return "ec-type-btn ec-type-btn--note";
  if (type === "task") return "ec-type-btn ec-type-btn--task";
  return "ec-type-btn ec-type-btn--event";
}

export function EntryCard({
  entry,
  showDate = false,
  compact = false,
  onExpand,
  expandView = false,
}: Props) {
  const qc = useQueryClient();
  const language = useLanguage();
  const t = useTexts(ENTRY_CARD_TEXTS);

  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: api.settings.get,
  });

  const [editing, setEditing] = useState(false);
  // The entry as the editor opened it. A change counts against this.
  const [opened, setOpened] = useState(entry);
  const [fieldErrors, setFieldErrors] = useState<EventErrors>({});
  const timeRef = useRef<HTMLInputElement>(null);
  const lengthRef = useRef<HTMLInputElement>(null);
  const [editContent, setEditContent] = useState(entry.content);
  const [editDate, setEditDate] = useState(entry.date);
  const [eventDraft, setEventDraft] = useState(() => eventDraftOf(entry));
  const [editingField, setEditingField] = useState<
    "deadline" | "follow_up" | null
  >(null);
  const [agentPanelOpen, setAgentPanelOpen] = useState(false);
  const deadlineRef = useRef<HTMLInputElement>(null);
  const followUpRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<NoteEditorHandle>(null);
  // Which field's clear (✕) button is mid-click. The ✕ fires on `onMouseDown`
  // (so it wins the race against the browser's own focus-driven blur), and
  // that blur must not re-save the input's still-old value on top of it — see
  // the guard in each field's `onBlur` below.
  const clearingFieldRef = useRef<"deadline" | "follow_up" | null>(null);

  function openEdit() {
    setOpened(entry);
    setFieldErrors({});
    setEditContent(entry.content);
    setEditDate(entry.date);
    setEventDraft(eventDraftOf(entry));
    setEditing(true);
  }
  function cancelEdit() {
    setEditing(false);
    setEditContent(entry.content);
    setEditDate(entry.date);
    setAgentPanelOpen(false);
  }

  const updateMutation = useMutation({
    mutationFn: (data: Parameters<typeof api.entries.update>[1]) =>
      api.entries.update(entry.id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["entries"] });
      qc.invalidateQueries({ queryKey: ["todos"] });
      // An update can touch date/deadline/follow_up or flip the type to/from
      // "event" (cycleType, saveField) — any of those can change what the
      // calendar grid and its day sidebar show, so the calendar cache must
      // never be left stale behind an entry edit.
      qc.invalidateQueries({ queryKey: ["calendar"] });
      setEditing(false);
      setEditingField(null);
    },
    // A sync can have changed the entry. The editor then says so.
    onError: () => qc.invalidateQueries({ queryKey: ["entries"] }),
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.entries.delete(entry.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["entries"] });
      qc.invalidateQueries({ queryKey: ["todos"] });
      qc.invalidateQueries({ queryKey: ["calendar"] });
    },
  });

  // While a save runs, a refetch can already show what it stored.
  const stale =
    editing && !updateMutation.isPending && changedSince(opened, entry);

  function saveEdit(markdown: string) {
    setEditContent(markdown);
    if (stale) return;
    const isEvent = opened.type === "event";
    const errors = isEvent
      ? eventErrors(opened, eventDraft, {
          time: !!timeRef.current?.validity.badInput,
          length: !!lengthRef.current?.validity.badInput,
        })
      : {};
    setFieldErrors(errors);
    if (errors.time || errors.length) return;
    const changes: Parameters<typeof api.entries.update>[1] = {
      ...(markdown !== opened.content && { content: markdown }),
      ...(editDate !== opened.date && { date: editDate }),
      ...(isEvent && eventChanges(opened, eventDraft)),
    };
    if (Object.keys(changes).length === 0) cancelEdit();
    else {
      const { content, date, time, duration } = opened;
      const base = { content, date, time, duration };
      updateMutation.mutate({ ...changes, opened: base });
    }
  }

  const previewType = useMemo(() => {
    // Only the type button ends an event (ADR-2027-01-01-rs6 rule 3).
    if (entry.type === "event") return "event";
    const detected = detectType(editContent);
    // The server keeps a repeating task a task without a marker in its text.
    return detected === "note" && entry.repeat ? "task" : detected;
  }, [editContent, entry.repeat, entry.type]);
  const typeWillChange = editing && previewType !== entry.type;
  const isFinished = entry.status === "finished";
  const isOverdue =
    entry.deadline && !isFinished && entry.deadline < todayStr();

  const assignees = entry.entities?.filter((e) => e.role === "assignee") ?? [];
  const mentions = entry.entities?.filter((e) => e.role === "mention") ?? [];

  function cycleType() {
    const next =
      TYPE_CYCLE[(TYPE_CYCLE.indexOf(entry.type) + 1) % TYPE_CYCLE.length];
    updateMutation.mutate({ type: next });
  }

  function cyclePriority() {
    const cur = entry.priority ?? null;
    const idx = PRIORITY_CYCLE.indexOf(cur);
    const next = PRIORITY_CYCLE[(idx + 1) % PRIORITY_CYCLE.length];
    updateMutation.mutate({ priority: next ?? "" });
  }

  function cycleComplexity() {
    const cur = entry.complexity ?? null;
    const idx = COMPLEXITY_CYCLE.indexOf(cur);
    const next = COMPLEXITY_CYCLE[(idx + 1) % COMPLEXITY_CYCLE.length];
    updateMutation.mutate({ complexity: next ?? "" });
  }

  function openFieldEdit(field: "deadline" | "follow_up") {
    setEditingField(field);
    setTimeout(() => {
      (field === "deadline" ? deadlineRef : followUpRef).current?.focus();
    }, 0);
  }

  function saveField(field: "deadline" | "follow_up", value: string) {
    updateMutation.mutate({ [field]: value });
  }

  const complexityLabel = entry.complexity
    ? t("complexity", { level: t(entry.complexity) })
    : t("setComplexity");
  const priorityLabel = entry.priority
    ? t("priority", { level: t(entry.priority) })
    : t("setPriority");

  const rootClass = [
    "ec-root",
    isFinished && "ec-root--finished",
    isOverdue && "ec-root--overdue",
    rootBorderClass(entry.type, !!isOverdue),
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={rootClass}>
      <div className="ec-top">
        {entry.type === "task" && (
          <button
            type="button"
            role="checkbox"
            aria-checked={isFinished}
            aria-label={isFinished ? t("markOpen") : t("markDone")}
            onClick={() =>
              updateMutation.mutate({
                status: isFinished ? "open" : "finished",
              })
            }
            className={`ec-check ${isFinished ? "ec-check--done" : "ec-check--open"}`}
          >
            {isFinished && (
              <Check size={11} className="ec-check-icon" aria-hidden="true" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={cycleType}
          aria-label={t("changeType", { type: t(entry.type) })}
          className={typeBtnClass(entry.type)}
        >
          {TYPE_ICON[entry.type]}
        </button>

        <div className="ec-body">
          {editing ? (
            <div>
              <NoteEditor
                key={entry.id}
                ref={editorRef}
                initialContent={editContent}
                onSave={saveEdit}
                onCancel={cancelEdit}
                onContentChange={(md: string) => setEditContent(md)}
              />
              {stale && (
                <p className="ec-field-error" role="alert">
                  {t("changedMeanwhile")}
                </p>
              )}
              {typeWillChange && (
                <p className="ec-warn-type">
                  ↳ {t("typeWillChange", { type: t(previewType) })}
                </p>
              )}
              {agentPanelOpen && (
                <NoteAgentChat
                  entryId={entry.id}
                  entryType={entry.type}
                  draftContent={editContent}
                  onApplyContent={(content) => {
                    setEditContent(content);
                    editorRef.current?.setContent(content);
                  }}
                  onClose={() => setAgentPanelOpen(false)}
                />
              )}
              <div className="ec-edit-row">
                <div className="ec-edit-left">
                  <span className="ec-lbl">{t("date")}</span>
                  <input
                    type="date"
                    aria-label={t("date")}
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="ec-date-inp"
                  />
                  {opened.type === "event" && (
                    <EventEditFields
                      entry={opened}
                      draft={eventDraft}
                      errors={fieldErrors}
                      timeRef={timeRef}
                      lengthRef={lengthRef}
                      onChange={(draft) => {
                        setEventDraft(draft);
                        setFieldErrors({});
                      }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAgentPanelOpen((v) => !v);
                    }}
                    aria-label={t("toggleAgent")}
                    title={t("agentHint")}
                    className={`ec-toggle-agent ${agentPanelOpen ? "ec-toggle-agent--open" : ""}`}
                  >
                    <Sparkles size={11} aria-hidden="true" />
                    Agent
                  </button>
                </div>
                <div className="ec-edit-actions">
                  <button
                    type="button"
                    onClick={() => editorRef.current?.triggerSave()}
                    disabled={updateMutation.isPending}
                    className="ec-btn-save"
                  >
                    {t("save")}
                  </button>
                  <button
                    type="button"
                    onClick={cancelEdit}
                    className="ec-btn-ghost"
                  >
                    {t("cancel")}
                  </button>
                </div>
              </div>
            </div>
          ) : compact ? (
            <p
              className={`ec-excerpt ${isFinished ? "ec-excerpt--done" : ""}`}
              dangerouslySetInnerHTML={{
                __html: (() => {
                  const plain = stripMarkdown(entry.content);
                  const truncated =
                    plain.length > 120 ? plain.slice(0, 120) + "…" : plain;
                  return colorizeRefs(truncated, settings?.meName);
                })(),
              }}
            />
          ) : (
            <div
              onClick={openEdit}
              className={`ec-md ${expandView ? "ec-md--expand" : "ec-md--collapse"} ${isFinished ? "ec-md--done" : ""}`}
            >
              <MarkdownDisplay
                content={entry.content}
                entities={entry.entities}
              />
            </div>
          )}
        </div>

        {!editing && (
          <button
            type="button"
            onClick={compact ? onExpand : openEdit}
            aria-label={compact ? t("open") : t("edit")}
            className="ec-fab"
          >
            {compact ? (
              <ArrowUpRight size={13} aria-hidden="true" />
            ) : (
              <Pencil size={13} aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      {!editing && (
        <div className="ec-strip">
          <div className="ec-chips">
            {showDate && entry.date && (
              <span className="ec-meta-date">
                {formatDate(entry.date, language)}
              </span>
            )}
            {entry.type === "event" && <EventMeta entry={entry} />}

            {assignees.map((e) => (
              <EntityBadge key={e.id + "a"} entity={e} prefix="@" />
            ))}
            {mentions
              .filter((m) => !assignees.find((a) => a.id === m.id))
              .map((e) => (
                <EntityBadge key={e.id + "m"} entity={e} />
              ))}

            {editingField === "deadline" ? (
              <span className="ec-flex">
                <Clock size={11} className="ec-icon-muted" aria-hidden="true" />
                <input
                  ref={deadlineRef}
                  aria-label={t("deadline")}
                  type="date"
                  defaultValue={entry.deadline ?? ""}
                  onBlur={(e) => {
                    if (clearingFieldRef.current === "deadline") {
                      clearingFieldRef.current = null;
                      return;
                    }
                    saveField("deadline", e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter")
                      saveField(
                        "deadline",
                        (e.target as HTMLInputElement).value,
                      );
                    if (e.key === "Escape") setEditingField(null);
                  }}
                  className="ec-inp-sm"
                />
                <button
                  type="button"
                  onMouseDown={() => {
                    clearingFieldRef.current = "deadline";
                    saveField("deadline", "");
                  }}
                  aria-label={t("removeDeadline")}
                  className="ec-x-clear"
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </span>
            ) : entry.deadline ? (
              <button
                type="button"
                onClick={() => openFieldEdit("deadline")}
                aria-label={t("changeDeadline", {
                  date: relativeDate(entry.deadline, language),
                })}
                className={`ec-chip ${isOverdue ? "ec-chip--overdue" : ""}`}
              >
                <Clock size={11} aria-hidden="true" />
                <span>{relativeDate(entry.deadline, language)}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openFieldEdit("deadline")}
                aria-label={t("addDeadline")}
                className="ec-chip-add"
              >
                <Clock size={11} aria-hidden="true" />
                <span>+{t("deadline")}</span>
              </button>
            )}

            {entry.type === "task" && (!isFinished || entry.repeat) && (
              <RepeatSelect
                label={t("repeat")}
                rule={entry.repeat}
                onChange={(repeat) => updateMutation.mutate({ repeat })}
              />
            )}

            {editingField === "follow_up" ? (
              <span className="ec-flex">
                <RefreshCw
                  size={11}
                  className="ec-icon-muted"
                  aria-hidden="true"
                />
                <input
                  ref={followUpRef}
                  aria-label={t("followUp")}
                  type="date"
                  defaultValue={entry.follow_up ?? ""}
                  onBlur={(e) => {
                    if (clearingFieldRef.current === "follow_up") {
                      clearingFieldRef.current = null;
                      return;
                    }
                    saveField("follow_up", e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter")
                      saveField(
                        "follow_up",
                        (e.target as HTMLInputElement).value,
                      );
                    if (e.key === "Escape") setEditingField(null);
                  }}
                  className="ec-inp-sm"
                />
                <button
                  type="button"
                  onMouseDown={() => {
                    clearingFieldRef.current = "follow_up";
                    saveField("follow_up", "");
                  }}
                  aria-label={t("removeFollowUp")}
                  className="ec-x-clear"
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </span>
            ) : entry.follow_up ? (
              <button
                type="button"
                onClick={() => openFieldEdit("follow_up")}
                aria-label={t("changeFollowUp", {
                  date: relativeDate(entry.follow_up, language),
                })}
                className="ec-chip ec-chip--follow"
              >
                <RefreshCw size={11} aria-hidden="true" />
                <span>{relativeDate(entry.follow_up, language)}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openFieldEdit("follow_up")}
                aria-label={t("addFollowUp")}
                className="ec-chip-add"
              >
                <RefreshCw size={11} aria-hidden="true" />
                <span>+{t("followUp")}</span>
              </button>
            )}
          </div>

          <div className="ec-rail">
            <button
              type="button"
              onClick={cycleComplexity}
              aria-label={complexityLabel}
              title={complexityLabel}
              className={levelBtnClass(entry.complexity)}
            >
              <Diamond
                size={12}
                fill={entry.complexity ? "currentColor" : "none"}
                aria-hidden="true"
              />
              {entry.complexity && (
                <span className="ec-lvl-letter" aria-hidden="true">
                  {t(`${entry.complexity}Short`)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={cyclePriority}
              aria-label={priorityLabel}
              title={priorityLabel}
              className={levelBtnClass(entry.priority)}
            >
              <Circle
                size={12}
                fill={entry.priority ? "currentColor" : "none"}
                aria-hidden="true"
              />
              {entry.priority && (
                <span className="ec-lvl-letter" aria-hidden="true">
                  {t(`${entry.priority}Short`)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => deleteMutation.mutate()}
              aria-label={t("delete")}
              className="ec-del"
            >
              <Trash2 size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function colorizeRefs(text: string, meName?: string): string {
  let result = escapeHtml(text);
  if (meName) {
    const safeName = escapeHtml(meName);
    // Replacer FUNCTION, not a replacement string — a plain string would let
    // "$&" / "$1" / … in meName expand against String.replace's special
    // substitution syntax instead of being inserted literally.
    result = result.replace(
      /@me\b/g,
      () => `<span class="ec-ref-at">@${safeName}</span>`,
    );
  }
  return result
    .replace(
      new RegExp(`@(${MENTION_NAME})`, "gu"),
      '<span class="ec-ref-at">@$1</span>',
    )
    .replace(
      new RegExp(`#(${MENTION_NAME})`, "gu"),
      '<span class="ec-ref-hash">#$1</span>',
    );
}
