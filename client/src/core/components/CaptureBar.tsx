import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  api,
  type CreatedEntry,
  type Entity,
  type EntityType,
} from "../lib/api.ts";
import { useAssistantPanel } from "../../ai/lib/useAssistantPanel.ts";
import { aiReceiver } from "../../ai/lib/aiReceiver.ts";
import { useAiState } from "../../ai/lib/useAiState.ts";
import { formatDate } from "../../../../shared/src/journal/journalDates.ts";
import {
  assistantRequestText,
  parseCapture,
  getAutocompleteContext,
  getDateContext,
  MENTION_NAME,
} from "../../../../shared/src/journal/captureParser.ts";
import { RepeatOptions } from "../../journal/components/RepeatSelect.tsx";
import { repeatText } from "../../journal/lib/repeatTexts.ts";
import { CAPTURE_TEXTS } from "../lib/captureTexts.ts";
import {
  translator,
  useLanguage,
  useTexts,
  type Language,
} from "../lib/language.ts";
import {
  DateField,
  LevelField,
  MarkerHint,
  type Level,
} from "./CaptureFields.tsx";
import { DatePicker } from "./DatePicker.tsx";
import { Btn } from "@rbe/orgme-ui";
import { Plus, Minus, CornerDownLeft, Square } from "lucide-react";

const AC_LIST_ID = "cbar-suggestions";
const acOptionId = (index: number) => `${AC_LIST_ID}-${index}`;

/** What the capture bar sends to `POST /api/entries`. */
type EntryDraft = Parameters<typeof api.entries.create>[0];

function sigilToType(sigil: "@" | "#"): EntityType {
  return sigil === "@" ? "person" : "topic";
}

/**
 * The line the capture bar shows after the AI set the type of a new entry,
 * e.g. „Als Termin erkannt: 27.11.2026, 10:00“. Null when the fixed rules
 * decided, so nothing is shown.
 */
export function aiDetectedLine(
  entry: CreatedEntry,
  language: Language,
): string | null {
  if (!entry.detectedByAi) return null;
  const t = translator(CAPTURE_TEXTS, language);
  if (entry.type === "event") {
    const time = entry.time ? `, ${entry.time}` : "";
    return t("foundEvent", { when: formatDate(entry.date, language) + time });
  }
  if (entry.type !== "task") return t("foundNote");
  return entry.deadline
    ? t("foundTaskDue", { date: formatDate(entry.deadline, language) })
    : t("foundTask");
}

/** The line after a save of a repeating task, as the owner may not have meant one. */
function repeatSavedLine(
  entry: CreatedEntry,
  language: Language,
): string | null {
  if (!entry.repeat || !entry.deadline) return null;
  return translator(CAPTURE_TEXTS, language)("savedRepeat", {
    repeat: repeatText(entry.repeat, language),
    date: formatDate(entry.deadline, language),
  });
}

export interface CaptureBarHandle {
  focus(): void;
}

export const CaptureBar = forwardRef<CaptureBarHandle>(
  function CaptureBar(_props, ref) {
    const t = useTexts(CAPTURE_TEXTS);
    const language = useLanguage();
    const qc = useQueryClient();
    const inputRef = useRef<HTMLTextAreaElement>(null);

    useImperativeHandle(ref, () => ({
      focus() {
        inputRef.current?.focus();
      },
    }));

    const assistant = useAssistantPanel();
    const [value, setValue] = useState("");
    const [detectedLine, setDetectedLine] = useState<string | null>(null);
    // The AI read the text as a request for the assistant (ADR-0007 decision
    // 10): nothing was saved, and the bar offers the hand-over or a note.
    const [requestOffer, setRequestOffer] = useState<EntryDraft | null>(null);
    const [expanded, setExpanded] = useState(false);
    const [acContext, setAcContext] = useState<{
      sigil: "@" | "#";
      query: string;
      start: number;
    } | null>(null);
    const [acIndex, setAcIndex] = useState(0);
    const [dateCtx, setDateCtx] = useState<{
      sigil: "!" | "~";
      start: number;
      partial: string;
    } | null>(null);

    // Resolved entity map: name → Entity (for the current input)
    const [resolvedEntities, setResolvedEntities] = useState<
      Record<string, Entity>
    >({});

    // Expanded fields
    const [exPriority, setExPriority] = useState<Level>("");
    const [exComplexity, setExComplexity] = useState<Level>("");
    const [exDeadline, setExDeadline] = useState("");
    const [exFollowUp, setExFollowUp] = useState("");
    const [exRepeat, setExRepeat] = useState("");

    const { data: ai } = useAiState();
    const { data: settings } = useQuery({
      queryKey: ["settings"],
      queryFn: api.settings.get,
    });

    // Autocomplete search
    const { data: acResults = [] } = useQuery({
      queryKey: ["ac", acContext?.sigil, acContext?.query],
      queryFn: () => {
        if (!acContext) return [];
        return api.entities.list({
          type: sigilToType(acContext.sigil),
          q: acContext.query || undefined,
        });
      },
      enabled: !!acContext,
    });

    const meEntity: Entity | null =
      settings?.meId && settings?.meName
        ? {
            id: settings.meId,
            name: settings.meName,
            type: "person",
            created_at: "",
            updated_at: "",
            deleted: 0,
            file_path: "",
          }
        : null;

    const acList = useMemo(() => {
      const base = acResults as Entity[];
      if (!acContext || acContext.sigil !== "@" || !meEntity) return base;
      if (!"me".startsWith(acContext.query.toLowerCase())) return base;
      // Filter out any literal "me" entity — @me is reserved as an alias for meEntity
      const filtered = base.filter(
        (e) => e.name.toLowerCase() !== "me" && e.id !== meEntity.id,
      );
      return [meEntity, ...filtered];
    }, [acResults, acContext, meEntity?.id]);

    function clearBar() {
      setValue("");
      setRequestOffer(null);
      setExpanded(false);
      setExPriority("");
      setExComplexity("");
      setExDeadline("");
      setExFollowUp("");
      setExRepeat("");
      setResolvedEntities({});
    }

    // The save that runs now, for „Stopp“ (ADR-0007 decision 11).
    const stopRef = useRef<AbortController | null>(null);
    // True while `submit` creates the entities, before the save starts.
    const preparingRef = useRef(false);

    const createEntryMutation = useMutation({
      mutationFn: async (data: EntryDraft) => {
        const stop = new AbortController();
        stopRef.current = stop;
        try {
          return await api.entries.create(data, stop.signal);
        } catch (err) {
          // The owner's stop is no failure: nothing is saved, the text stays.
          if (stop.signal.aborted) return null;
          throw err;
        } finally {
          if (stopRef.current === stop) stopRef.current = null;
        }
      },
      onSuccess: (answer, draft) => {
        if (!answer) return;
        if ("request" in answer) {
          setDetectedLine(null);
          setRequestOffer(draft);
          return;
        }
        setDetectedLine(
          repeatSavedLine(answer, language) ?? aiDetectedLine(answer, language),
        );
        qc.invalidateQueries({ queryKey: ["entries"] });
        qc.invalidateQueries({ queryKey: ["todos"] });
        // A new entry can be a "event:" or carry !deadline/~follow_up — any
        // of those must show up on /calendar without a full reload.
        qc.invalidateQueries({ queryKey: ["calendar"] });
        clearBar();
      },
    });

    /**
     * Hands `text` to the assistant panel. Without an AI the panel shows
     * its notice and the text stays in the bar.
     */
    function handOver(text: string) {
      if (ai?.state !== "ready") {
        assistant.openPanel();
        return;
      }
      setDetectedLine(null);
      clearBar();
      assistant.ask(text);
    }

    /** Saves the offered request as a note after all, without the AI. */
    function saveOfferAsNote() {
      if (!requestOffer) return;
      createEntryMutation.mutate({
        ...requestOffer,
        type: "note",
        repeat: undefined,
        classify: false,
      });
    }

    // Handle input changes
    const handleChange = useCallback((e: ChangeEvent<HTMLTextAreaElement>) => {
      const val = e.target.value;
      setValue(val);
      setDetectedLine(null);
      setRequestOffer(null);
      const pos = e.target.selectionStart ?? val.length;
      const ac = getAutocompleteContext(val, pos);
      setAcContext(ac);
      setAcIndex(0);
      // Only show date picker when not in @ or # autocomplete
      setDateCtx(ac ? null : getDateContext(val, pos));
    }, []);

    async function createEntity(
      sigil: "@" | "#",
      name: string,
    ): Promise<Entity | null> {
      try {
        const entity = await api.entities.create(name, sigilToType(sigil));
        qc.invalidateQueries({ queryKey: ["entities"] });
        qc.invalidateQueries({ queryKey: ["ac"] });
        return entity;
      } catch {
        // Entity may already exist — find it by name+type
        try {
          const results = await api.entities.list({
            type: sigilToType(sigil),
            q: name,
          });
          // The server compares names without their case too.
          const wanted = name.toLowerCase();
          return results.find((e) => e.name.toLowerCase() === wanted) ?? null;
        } catch {
          return null;
        }
      }
    }

    function selectAcItem(entity: Entity) {
      if (!acContext) return;
      const before = value.slice(0, acContext.start);
      const after = value.slice(acContext.start + acContext.query.length + 1);
      const newVal = `${before}${acContext.sigil}${entity.name} ${after}`;
      setValue(newVal);
      setResolvedEntities((prev) => ({ ...prev, [entity.name]: entity }));
      setAcContext(null);
      setTimeout(() => {
        inputRef.current?.focus();
        const pos = before.length + entity.name.length + 2;
        inputRef.current?.setSelectionRange(pos, pos);
      }, 0);
    }

    async function selectOrCreateAcItem() {
      if (!acContext) return;
      if (acIndex < acList.length) {
        selectAcItem(acList[acIndex]);
      } else if (acContext.query.length > 0) {
        // Create instantly — no dialog
        const entity = await createEntity(acContext.sigil, acContext.query);
        if (entity) selectAcItem(entity);
        else setAcContext(null);
      }
    }

    function selectDate(dateStr: string) {
      if (!dateCtx) return;
      const before = value.slice(0, dateCtx.start);
      const after = value.slice(dateCtx.start + 1 + dateCtx.partial.length);
      const newVal = `${before}${dateCtx.sigil}${dateStr} ${after}`;
      setValue(newVal);
      setDateCtx(null);
      setTimeout(() => {
        inputRef.current?.focus();
        const pos = dateCtx.start + 1 + dateStr.length + 1;
        inputRef.current?.setSelectionRange(pos, pos);
      }, 0);
    }

    const handleKeyDown = useCallback(
      async (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Escape" && stopRef.current) {
          e.preventDefault();
          stopRef.current.abort();
          return;
        }
        if (dateCtx) {
          if (e.key === "Escape") {
            e.preventDefault();
            setDateCtx(null);
            return;
          }
        }
        if (acContext) {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setAcIndex((i) => Math.min(i + 1, acList.length));
            return;
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setAcIndex((i) => Math.max(i - 1, 0));
            return;
          }
          if (e.key === "Tab") {
            e.preventDefault();
            await selectOrCreateAcItem();
            return;
          }
          if (e.key === "Escape") {
            setAcContext(null);
            return;
          }
        }
        if (e.key === "Enter" && !e.shiftKey) {
          if (acContext && acList.length > 0) {
            e.preventDefault();
            await selectOrCreateAcItem();
            return;
          }
          e.preventDefault();
          await submit();
        }
      },
      [acContext, acList, acIndex, value, dateCtx],
    );

    async function submit() {
      // One save at a time; a running one has „Stopp“.
      if (!value.trim() || stopRef.current || preparingRef.current) return;
      preparingRef.current = true;
      try {
        await submitText();
      } finally {
        preparingRef.current = false;
      }
    }

    async function submitText() {
      // The marker `ki:` hands the text to the assistant at once and saves
      // nothing; it wins over the AI type detection.
      const marked = assistantRequestText(value);
      if (marked !== null) {
        if (marked) handOver(marked);
        return;
      }
      // Enter again while the offer shows is „An Assistent“.
      if (requestOffer) {
        handOver(value.trim());
        return;
      }

      const parsed = parseCapture(value);

      // Auto-create any entities that were typed but not picked from autocomplete
      const resolved = { ...resolvedEntities };
      for (let i = 0; i < parsed.mentionNames.length; i++) {
        const name = parsed.mentionNames[i];
        const sigil = parsed.mentionSigils[i] as "@" | "#";
        if (!resolved[name] && name.length > 0) {
          if (name.toLowerCase() === "me" && meEntity) {
            resolved[name] = meEntity;
          } else {
            const entity = await createEntity(sigil, name);
            if (entity) resolved[name] = entity;
          }
        }
      }

      const allMentionIds: string[] = [];
      const allAssigneeIds: string[] = [];
      for (let i = 0; i < parsed.mentionNames.length; i++) {
        const name = parsed.mentionNames[i];
        const sigil = parsed.mentionSigils[i];
        const entity = resolved[name];
        if (entity) {
          allMentionIds.push(entity.id);
          if (sigil === "@") allAssigneeIds.push(entity.id);
        }
      }

      createEntryMutation.mutate({
        content: parsed.content || value.trim(),
        // A marker (`event:`, `todo:`, `[ ]`, `!Frist`, `!monthly`) fixes the type. Without
        // one, the server lets the AI decide if the owner turned that on.
        // A chosen repetition makes a task too.
        type:
          parsed.type !== "note" ? parsed.type : exRepeat ? "task" : undefined,
        classify: true,
        priority: exPriority || parsed.priority || undefined,
        complexity: exComplexity || parsed.complexity || undefined,
        deadline: exDeadline || parsed.deadline || undefined,
        follow_up: exFollowUp || parsed.follow_up || undefined,
        repeat:
          parsed.type === "event"
            ? undefined
            : exRepeat || parsed.repeat || undefined,
        assigneeIds: allAssigneeIds,
        mentionIds: allMentionIds,
      });
    }

    // Colorize @mentions and #tags in textarea overlay
    const highlighted = value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/@me\b/g, '<span class="cbar-hl-inner-at">@me</span>')
      .replace(
        new RegExp(`@(${MENTION_NAME})`, "gu"),
        '<span class="cbar-hl-inner-at">@$1</span>',
      )
      .replace(
        new RegExp(`#(${MENTION_NAME})`, "gu"),
        '<span class="cbar-hl-inner-hash">#$1</span>',
      )
      .replace(/!(\S+)/g, '<span class="cbar-hl-inner-bang">!$1</span>')
      .replace(/~(\S+)/g, '<span class="cbar-hl-inner-tilde">~$1</span>')
      .replace(
        /\%\((high|medium|low|h|m|l),(high|medium|low|h|m|l)\)/gi,
        '<span class="cbar-hl-inner-pctfull">%($1,$2)</span>',
      )
      .replace(
        /%(high|medium|low|h|m|l)\b/gi,
        '<span class="cbar-hl-inner-pct1">%$1</span>',
      )
      .replace(
        /\^(high|medium|low|h|m|l)\b/gi,
        '<span class="cbar-hl-inner-caret">^$1</span>',
      );

    // An event does not repeat, so its field is off.
    const isEvent = parseCapture(value).type === "event";
    const showAc = !!acContext;
    const isMe =
      acContext?.sigil === "@" &&
      acContext.query.toLowerCase() === "me" &&
      meEntity !== null;
    const offersCreate = !!acContext && acContext.query.length > 0 && !isMe;
    const acOptions = acList.length + (offersCreate ? 1 : 0);

    return (
      <div className="design-view cbar-root">
        {expanded && (
          <div className="design-view-fields cbar-options">
            <LevelField
              label={t("priority")}
              value={exPriority}
              onChange={setExPriority}
            />
            <LevelField
              label={t("complexity")}
              value={exComplexity}
              onChange={setExComplexity}
            />
            <DateField
              label={t("deadline")}
              value={exDeadline}
              onChange={setExDeadline}
            />
            <DateField
              label={t("followUp")}
              value={exFollowUp}
              onChange={setExFollowUp}
            />
            <label className="design-view-field">
              {t("repeat")}
              <select
                value={isEvent ? "" : exRepeat}
                disabled={isEvent}
                onChange={(e) => setExRepeat(e.target.value)}
              >
                <RepeatOptions rule={exRepeat} />
              </select>
            </label>
          </div>
        )}

        <div className="cbar-row">
          <div className="cbar-input-col">
            <div
              aria-hidden
              className="cbar-hl"
              dangerouslySetInnerHTML={{ __html: highlighted + "&nbsp;" }}
            />

            <textarea
              ref={inputRef}
              value={value}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              onSelect={(e) => {
                const pos = (e.target as HTMLTextAreaElement).selectionStart;
                const ac = getAutocompleteContext(value, pos);
                setAcContext(ac);
                setDateCtx(ac ? null : getDateContext(value, pos));
              }}
              rows={1}
              aria-label={t("label")}
              placeholder={t("example")}
              aria-autocomplete="list"
              aria-controls={showAc ? AC_LIST_ID : undefined}
              aria-activedescendant={
                showAc && acIndex < acOptions ? acOptionId(acIndex) : undefined
              }
              className="cbar-ta"
            />

            {showAc && (
              <div
                className="cbar-ac"
                id={AC_LIST_ID}
                role="listbox"
                aria-label={t("suggestions")}
              >
                {acList.map((ent, i) => (
                  <div
                    key={ent.id}
                    id={acOptionId(i)}
                    role="option"
                    aria-selected={i === acIndex}
                    className={`cbar-ac-item ${i === acIndex ? "cbar-ac-item--active" : ""}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectAcItem(ent);
                    }}
                  >
                    <span
                      className={
                        acContext!.sigil === "@"
                          ? "cbar-sigil-at"
                          : "cbar-sigil-hash"
                      }
                    >
                      {acContext!.sigil}
                    </span>
                    <span className="cbar-ac-name">{ent.name}</span>
                  </div>
                ))}
                {offersCreate && (
                  <div
                    id={acOptionId(acList.length)}
                    role="option"
                    aria-selected={acIndex === acList.length}
                    className={`cbar-ac-item cbar-ac-create ${acIndex === acList.length ? "cbar-ac-item--active" : ""}`}
                    onMouseDown={async (e) => {
                      e.preventDefault();
                      await selectOrCreateAcItem();
                    }}
                  >
                    <span
                      className={
                        acContext!.sigil === "@"
                          ? "cbar-sigil-at"
                          : "cbar-sigil-hash"
                      }
                    >
                      {acContext!.sigil}
                    </span>
                    <span>{t("create", { name: acContext!.query })}</span>
                  </div>
                )}
              </div>
            )}

            {dateCtx && (
              <DatePicker
                onSelect={selectDate}
                onClose={() => setDateCtx(null)}
                onEscape={() => {
                  setDateCtx(null);
                  inputRef.current?.focus();
                }}
                initialDate={
                  /^\d{4}-\d{2}-\d{2}$/.test(dateCtx.partial)
                    ? dateCtx.partial
                    : undefined
                }
              />
            )}
          </div>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? t("fewerOptions") : t("moreOptions")}
            aria-expanded={expanded}
            className="ui-btn ui-btn--ghost cbar-expand"
          >
            {expanded ? (
              <Minus size={14} aria-hidden="true" />
            ) : (
              <Plus size={14} aria-hidden="true" />
            )}
          </button>

          {createEntryMutation.isPending ? (
            <button
              type="button"
              onClick={() => stopRef.current?.abort()}
              aria-label={t("stopLabel")}
              title={t("stopHint")}
              className="ui-btn ui-btn--primary"
            >
              <span>{t("stop")}</span>
              <Square size={11} aria-hidden="true" fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!value.trim()}
              aria-label={t("saveLabel")}
              className="ui-btn ui-btn--primary"
            >
              <span>{t("save")}</span>
              <CornerDownLeft size={13} aria-hidden="true" />
            </button>
          )}
        </div>

        {detectedLine && (
          <div className="cbar-detected" role="status">
            {detectedLine}
          </div>
        )}

        {requestOffer && (
          <div className="cbar-detected design-view-actions" role="status">
            <span>{t("foundRequest")}</span>
            <Btn size="sm" onClick={() => handOver(value.trim())}>
              {t("toAssistant")}
            </Btn>
            <Btn
              variant="secondary"
              size="sm"
              onClick={saveOfferAsNote}
              disabled={createEntryMutation.isPending}
            >
              {t("asNote")}
            </Btn>
          </div>
        )}

        {settings?.aiCaptureClassify && ai?.state === "ready" && (
          <div className="cbar-hint">
            {t("receiver", { receiver: aiReceiver(ai, language) })}
          </div>
        )}

        <MarkerHint />
      </div>
    );
  },
);
