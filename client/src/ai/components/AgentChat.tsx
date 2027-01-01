import { useRef, useState, useEffect, type KeyboardEvent } from "react";
import { Send, Square, X } from "lucide-react";
import { Btn } from "@rbe/orgme-ui";
import { streamAgent, api } from "../../core/lib/api.ts";
import type { AgentStreamEvent, ConfirmAction } from "../../core/lib/api.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { nameList } from "../lib/aiReceiver.ts";
import { ASSISTANT_TEXTS } from "../lib/assistantTexts.ts";
import { AgentMessage, type Message, type ToolCall } from "./AgentMessage.tsx";
import { ConfirmActionDialog } from "./ConfirmActionDialog.tsx";
import type { AssistantRequest } from "../lib/useAssistantPanel.ts";
import { v4 as uuidv4 } from "uuid";

/** A confirm event that waits for its dialog, and the answer it belongs to. */
interface PendingConfirm {
  action: ConfirmAction;
  messageIdx: number;
}

interface Props {
  /** The stored thread of this note, when the chat belongs to one. */
  entryId?: string;
  /**
   * Names a stored thread, such as the global assistant's. Like `entryId`, it
   * is checked before the first turn: an existing conversation can be
   * continued or replaced. Wins over `entryId`.
   */
  threadId?: string;
  entryType?: string;
  /**
   * The editor's current text, saved or not. `get_entry` reads only the saved
   * entry, so without this the agent answers about the last saved version.
   */
  draftContent?: string;
  /** Shows „In Notiz übernehmen“ under each answer when given. */
  onApplyContent?: (content: string) => void;
  /** Shows a „Schließen“ button in the header when given. */
  onClose?: () => void;
  /** The header title. Without it the title is „Agent“. */
  title?: string;
  /** The subsystems whose tools the assistant has, for the text of an empty chat. */
  subsystems?: readonly string[];
  /**
   * A text handed over from elsewhere (the capture bar), sent once as the
   * next turn when the chat is idle. A stored thread is continued for it.
   */
  request?: AssistantRequest | null;
  /** Called with the id of `request` when it was sent. */
  onRequestSent?: (id: number) => void;
}

/**
 * The note context of one agent turn, sent as `systemPrompt`; empty when the
 * chat belongs to no note. The server holds the base prompt and puts this
 * after it. It passes the context to the model on every call and does not
 * store it in the thread, so the editor text it carries is always the text of
 * this turn.
 */
export function buildAgentSystemPrompt({
  entryId,
  entryType,
  draftContent,
}: {
  entryId?: string;
  entryType?: string;
  draftContent?: string;
}): string {
  if (!entryId) return "";
  const parts = [
    `Context: The user is currently working on a ${entryType ?? "note"} with ID "${entryId}".`,
  ];
  if (draftContent === undefined) {
    parts.push(
      `When they refer to "this note", "this entry", "this task", or similar, call get_entry with id="${entryId}" to fetch its full content first.`,
    );
  } else {
    parts.push(
      `When they refer to "this note", "this entry", "this task", or similar, they mean the text in the editor below. It may contain changes that are not saved yet, so use it instead of get_entry for this entry. When asked to rewrite or produce a full replacement, respond with the complete updated text and nothing else.`,
      `\n<editor_text>\n${draftContent}\n</editor_text>`,
    );
  }
  return parts.join(" ");
}

export function AgentChat({
  entryId,
  threadId: namedThread,
  entryType,
  draftContent,
  onApplyContent,
  onClose,
  title,
  subsystems = [],
  request,
  onRequestSent,
}: Props) {
  const t = useTexts(ASSISTANT_TEXTS);
  const language = useLanguage();
  // The thread whose checkpoint may already exist: the named one, or the entry's.
  const storedThread = namedThread ?? entryId;
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  // One dialog at a time: the first entry is open, the rest wait.
  const [confirmQueue, setConfirmQueue] = useState<PendingConfirm[]>([]);
  const [checkpoint, setCheckpoint] = useState<"checking" | "found" | "ready">(
    storedThread ? "checking" : "ready",
  );
  // The stored thread's earlier turns, shown when the user continues it.
  const storedMessages = useRef<Message[]>([]);
  const messagesRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  // The answer that runs now, for „Stopp“.
  const runningIdx = useRef<number | null>(null);
  const threadId = useRef(storedThread ?? uuidv4());

  useEffect(() => {
    if (messages.length === 0) return;
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(
    () => () => {
      cancelRef.current?.();
    },
    [],
  );

  // The input is off while an answer runs, so after the last dialog the
  // keyboard goes on at „Stopp“.
  const dialogOpen = confirmQueue.length > 0;
  const dialogWasOpen = useRef(false);
  useEffect(() => {
    if (dialogWasOpen.current && !dialogOpen) stopButton.current?.focus();
    dialogWasOpen.current = dialogOpen;
  }, [dialogOpen]);

  // Escape stops a running answer; an open confirm dialog takes Escape itself.
  useEffect(() => {
    if (!busy || confirmQueue.length > 0) return;
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      stop();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (!storedThread) return;
    let stale = false;
    api.ai
      .checkThread(storedThread)
      .then(({ exists, messages: stored }) => {
        if (stale) return;
        storedMessages.current = stored ?? [];
        setCheckpoint(exists ? "found" : "ready");
      })
      .catch(() => {
        if (!stale) setCheckpoint("ready");
      });
    return () => {
      stale = true;
    };
  }, [storedThread]);

  function handleContinue() {
    setMessages(storedMessages.current);
    setCheckpoint("ready");
  }

  async function handleStartFresh() {
    storedMessages.current = [];
    if (storedThread) {
      try {
        await api.ai.deleteThread(storedThread);
      } catch {
        /* proceed anyway */
      }
    }
    setCheckpoint("ready");
  }

  // A handed-over request waits until the stored thread is checked and no turn
  // runs. The same id is never sent twice, also when an effect runs again.
  const sentRequest = useRef<number | null>(null);
  useEffect(() => {
    if (!request || busy || checkpoint === "checking") return;
    if (sentRequest.current === request.id) return;
    if (checkpoint === "found") {
      handleContinue();
      return;
    }
    sentRequest.current = request.id;
    onRequestSent?.(request.id);
    void send(request.text);
  }, [request, busy, checkpoint]);

  /** Sends `handedOver`, or else the typed input, as a new turn. */
  async function send(handedOver?: string) {
    const text = (handedOver ?? input).trim();
    if (!text || busy) return;

    const userMsg: Message = { role: "user", content: text };
    const history = [...messages, userMsg];
    setMessages(history);
    if (handedOver === undefined) setInput("");
    setBusy(true);

    const assistantIdx = history.length;
    runningIdx.current = assistantIdx;
    setMessages((prev) => [
      ...prev,
      { role: "assistant", content: "", streaming: true, toolCalls: [] },
    ]);

    // Only the new message: the thread's checkpoint already holds the
    // conversation, and the server appends what it receives. Sending the
    // whole transcript stored every earlier turn again, so the provider got
    // 1, then 5, then 11 messages (ORGME-AGENT-HISTORY).
    const wireMessages = [{ role: userMsg.role, content: userMsg.content }];

    // Pre-tool phase: tokens that arrive before the first tool_start are
    // pre-decision reasoning (shown dim, not as the answer).
    // Ollama `think:true` also sends explicit `type:"thinking"` events which
    // always go to reasoning regardless of phase.
    let preToolPhase = true;

    const context = buildAgentSystemPrompt({
      entryId,
      entryType,
      draftContent,
    });
    cancelRef.current = streamAgent(
      {
        messages: wireMessages,
        threadId: threadId.current,
        ...(context ? { systemPrompt: context } : {}),
      },
      (event: AgentStreamEvent) => {
        if (event.type === "thinking") {
          // Explicit thinking token from Ollama (think:true) or Anthropic extended thinking.
          // Always stored in `thinking` (never promoted to content).
          const thinkChunk = event.content ?? "";
          if (!thinkChunk) return;
          setMessages((prev) => {
            const next = [...prev];
            const msg = next[assistantIdx];
            next[assistantIdx] = {
              ...msg,
              thinking: (msg.thinking ?? "") + thinkChunk,
            };
            return next;
          });
        } else if (event.type === "token") {
          const token = event.content ?? "";
          if (!token) return;
          // Read the phase now, not in the updater: React may run the updater
          // after a later `tool_start` of the same network chunk, which put
          // the reasoning into the answer (ORGME-AGENT-PHASE-RACE).
          const isReasoning = preToolPhase;
          setMessages((prev) => {
            const next = [...prev];
            const msg = next[assistantIdx];
            next[assistantIdx] = isReasoning
              ? { ...msg, reasoning: (msg.reasoning ?? "") + token }
              : { ...msg, content: msg.content + token };
            return next;
          });
        } else if (event.type === "tool_start") {
          preToolPhase = false;
          setMessages((prev) => {
            const next = [...prev];
            const tc: ToolCall = {
              tool: event.tool ?? "",
              input: event.input ?? {},
            };
            next[assistantIdx] = {
              ...next[assistantIdx],
              toolCalls: [...(next[assistantIdx].toolCalls ?? []), tc],
            };
            return next;
          });
        } else if (event.type === "tool_end") {
          setMessages((prev) => {
            const next = [...prev];
            const tcs = [...(next[assistantIdx].toolCalls ?? [])];
            const idx = [...tcs]
              .reverse()
              .findIndex(
                (tc) => tc.tool === event.tool && tc.output === undefined,
              );
            if (idx >= 0)
              tcs[tcs.length - 1 - idx] = {
                ...tcs[tcs.length - 1 - idx],
                output: event.output,
              };
            next[assistantIdx] = { ...next[assistantIdx], toolCalls: tcs };
            return next;
          });
        } else if (event.type === "confirm") {
          const action = event.action;
          if (!action) return;
          setConfirmQueue((prev) => [
            ...prev,
            { action, messageIdx: assistantIdx },
          ]);
        } else if (event.type === "confirm_expired") {
          if (event.action) expireConfirm(assistantIdx, event.action);
        } else if (event.type === "done") {
          const noToolCalled = preToolPhase;
          setMessages((prev) => {
            const next = [...prev];
            const msg = next[assistantIdx];
            // If no tool was ever called and all tokens landed in reasoning,
            // promote reasoning (pre-tool tokens) to content.
            // `thinking` (explicit thinking blocks) is NEVER promoted.
            const promote = noToolCalled && msg.reasoning && !msg.content;
            next[assistantIdx] = {
              ...msg,
              streaming: false,
              content: promote ? (msg.reasoning ?? "") : msg.content,
              reasoning: promote ? undefined : msg.reasoning,
              // thinking stays as-is — always collapsible, never in content
            };
            return next;
          });
          runningIdx.current = null;
          setBusy(false);
        } else if (event.type === "error") {
          setMessages((prev) => {
            const next = [...prev];
            next[assistantIdx] = {
              ...next[assistantIdx],
              content:
                next[assistantIdx].content ||
                t("error", { message: event.message ?? "" }),
              streaming: false,
            };
            return next;
          });
          runningIdx.current = null;
          setBusy(false);
        }
      },
    );
  }

  /**
   * „Stopp“ (ADR-0007 decision 11): ends the request, so the server ends the
   * run and the model call. What arrived stays, marked „Gestoppt“. Open
   * confirm dialogs of the answer are cancelled, so nothing is sent.
   */
  function stop() {
    const idx = runningIdx.current;
    if (idx === null) return;
    cancelRef.current?.();
    cancelRef.current = null;
    runningIdx.current = null;
    const dropped = confirmQueue.filter((p) => p.messageIdx === idx);
    const lines = dropped.map((p) => t("cancelled", { tool: p.action.tool }));
    for (const p of dropped) {
      // The server drops a waiting call after 10 minutes anyway, and only
      // „Ausführen“ runs it, so a failed cancel request sends nothing.
      api.ai.cancelAction(p.action.id).catch(() => undefined);
    }
    setConfirmQueue((prev) => prev.filter((p) => p.messageIdx !== idx));
    setMessages((prev) => {
      const next = [...prev];
      const msg = next[idx];
      if (!msg) return prev;
      const reasoningOnly =
        !msg.content && !!msg.reasoning && !msg.toolCalls?.length;
      next[idx] = {
        ...msg,
        streaming: false,
        stopped: true,
        content: reasoningOnly ? (msg.reasoning ?? "") : msg.content,
        reasoning: reasoningOnly ? undefined : msg.reasoning,
        notes: [...(msg.notes ?? []), ...lines],
      };
      return next;
    });
    setBusy(false);
  }

  function addNote(messageIdx: number, line: string) {
    setMessages((prev) => {
      const next = [...prev];
      const msg = next[messageIdx];
      if (msg)
        next[messageIdx] = { ...msg, notes: [...(msg.notes ?? []), line] };
      return next;
    });
  }

  /** Nobody answered in time: the server forgot the call, so its dialog closes. */
  function expireConfirm(messageIdx: number, { id, tool }: ConfirmAction) {
    addNote(messageIdx, t("expired", { tool }));
    setConfirmQueue((prev) => prev.filter((p) => p.action.id !== id));
  }

  function answerConfirm(pending: PendingConfirm, line: string) {
    addNote(pending.messageIdx, line);
    setConfirmQueue((prev) => prev.filter((p) => p !== pending));
  }

  function handleKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  return (
    <div className="agt">
      <div className="agt-hdr">
        <span className="agt-hdr-title">{title ?? t("agent")}</span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="agt-hdr-x"
            aria-label={t("close")}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <div ref={messagesRef} className="agt-scroll">
        {checkpoint === "checking" && (
          <p className="agt-hint">{t("checking")}</p>
        )}

        {checkpoint === "found" && (
          <div className="agt-bnr">
            <p>{t(namedThread ? "storedAssistant" : "storedEntry")}</p>
            <div className="agt-bnr-row">
              <Btn size="sm" onClick={handleContinue}>
                {t("continue")}
              </Btn>
              <Btn
                variant="secondary"
                size="sm"
                onClick={() => void handleStartFresh()}
              >
                {t("startFresh")}
              </Btn>
            </div>
          </div>
        )}

        {checkpoint === "ready" && messages.length === 0 && (
          <p className="agt-hint">
            {subsystems.length > 0
              ? t("askWith", { names: nameList(subsystems, language) })
              : t("ask")}
          </p>
        )}

        {messages.map((msg, i) => (
          <AgentMessage key={i} message={msg} onApply={onApplyContent} />
        ))}
      </div>

      <div className="agt-in-wrap">
        <div className="agt-in-row">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKey}
            aria-label={t("message")}
            placeholder={t("messageHint")}
            rows={2}
            disabled={busy || checkpoint !== "ready"}
            className="agt-ta"
          />
          {busy ? (
            <button
              ref={stopButton}
              type="button"
              onClick={stop}
              className="agt-send"
              aria-label={t("stop")}
              title={t("stopHint")}
            >
              <Square size={12} aria-hidden="true" fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void send()}
              disabled={checkpoint !== "ready" || !input.trim()}
              className="agt-send"
              aria-label={t("send")}
            >
              <Send size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {confirmQueue[0] && (
        <ConfirmActionDialog
          key={confirmQueue[0].action.id}
          action={confirmQueue[0].action}
          onAnswered={(line) => answerConfirm(confirmQueue[0], line)}
        />
      )}
    </div>
  );
}
