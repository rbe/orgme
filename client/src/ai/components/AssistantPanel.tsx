import { useEffect, useRef, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { api } from "../../core/lib/api.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { AgentChat } from "./AgentChat.tsx";
import {
  assistantToolsLine,
  assistantOffLine,
  assistantReceiverLine,
  noAiText,
} from "../lib/aiReceiver.ts";
import { ASSISTANT_TEXTS } from "../lib/assistantTexts.ts";
import { useAiState } from "../lib/useAiState.ts";
import { useStaysTrue } from "../lib/useStaysTrue.ts";
import { useAssistantPanel } from "../lib/useAssistantPanel.ts";
import { useAssistantSubsystems } from "../lib/useAssistantSubsystems.ts";
import { useAssistantTools } from "../lib/useAssistantTools.ts";

/** The stored conversation of the global assistant (ADR-0007). */
export const ASSISTANT_THREAD_ID = "assistant";

/** The chat of the panel. Once shown, it stays, so that a running answer goes on. */
function PanelChat({
  ready,
  subsystems,
}: {
  ready: boolean;
  subsystems: string[];
}) {
  const { request, requestSent } = useAssistantPanel();
  const shown = useStaysTrue(ready);
  if (!shown) return null;
  return (
    <AgentChat
      threadId={ASSISTANT_THREAD_ID}
      subsystems={subsystems}
      request={ready ? request : null}
      onRequestSent={requestSent}
    />
  );
}

/**
 * The side panel of the one assistant, available in every view. Before the
 * first question it names who receives the data and which tools of the AI
 * service the assistant may pass it to. Without an AI it says why and shows no input: the
 * app is fully usable without AI.
 */
export function AssistantPanel() {
  const t = useTexts(ASSISTANT_TEXTS);
  const language = useLanguage();
  const { open, closePanel } = useAssistantPanel();
  const panel = useRef<HTMLElement>(null);
  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: api.settings.get,
    enabled: open,
  });
  const { data: ai } = useAiState();
  const subsystems = useAssistantSubsystems();
  const ready = ai?.state === "ready";
  const tools = useAssistantTools(open && ready);

  useEffect(() => {
    if (open) panel.current?.focus();
  }, [open]);

  if (!open) return null;

  const toolsLine = tools && assistantToolsLine(tools, language);
  const offLine = subsystems && assistantOffLine(subsystems.off, language);

  function handleKey(e: KeyboardEvent<HTMLElement>) {
    // In a dialog, Escape answers the dialog. The panel stays open.
    const inDialog = (e.target as Element).closest('[role="dialog"]');
    if (e.key === "Escape" && !inDialog) {
      e.stopPropagation();
      closePanel();
    }
  }

  return (
    <aside
      ref={panel}
      className="design-view assistant-panel"
      aria-label={t("assistant")}
      tabIndex={-1}
      onKeyDown={handleKey}
    >
      <div className="assistant-panel-hdr">
        <h2 className="assistant-panel-title">{t("assistant")}</h2>
        <button
          type="button"
          className="shell-icon-btn"
          onClick={closePanel}
          aria-label={t("close")}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="assistant-panel-notice" role="note">
        {(!settings || !ai) && <p>{t("settingsLoading")}</p>}
        {ai && !ready && <p>{noAiText(ai, language)}</p>}
        {ready && subsystems && (
          <p>{assistantReceiverLine(ai, subsystems.on, language)}</p>
        )}
        {ready && offLine && <p>{offLine}</p>}
        {ready && toolsLine && <p>{toolsLine}</p>}
      </div>
      <PanelChat
        ready={ready && subsystems !== null && tools !== null}
        subsystems={subsystems?.on ?? []}
      />
    </aside>
  );
}
