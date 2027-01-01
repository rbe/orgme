import type { ComponentProps } from "react";
import { AgentChat } from "./AgentChat.tsx";
import {
  assistantReceiverLine,
  assistantToolsLine,
  noAiText,
} from "../lib/aiReceiver.ts";
import { useLanguage } from "../../core/lib/language.ts";
import { useAiState } from "../lib/useAiState.ts";
import { useAssistantSubsystems } from "../lib/useAssistantSubsystems.ts";
import { useAssistantTools } from "../lib/useAssistantTools.ts";
import { useStaysTrue } from "../lib/useStaysTrue.ts";

/**
 * The chat about one entry. It names who receives the questions (ADR-0007
 * decision 6), so it waits until the switches of the subsystems and the tools of
 * the AI service are known.
 */
export function NoteAgentChat(props: ComponentProps<typeof AgentChat>) {
  const language = useLanguage();
  const { data: ai } = useAiState();
  const subsystems = useAssistantSubsystems();
  const ready = ai?.state === "ready";
  const tools = useAssistantTools(ready);
  // Once shown, the chat stays, so that a text or a running answer is not lost.
  const shown = useStaysTrue(
    subsystems !== null && ai !== undefined && (!ready || tools !== null),
  );
  if (!subsystems || !shown) return null;
  const { on } = subsystems;
  const toolsLine = ready && tools && assistantToolsLine(tools, language);
  return (
    <>
      {ai && (
        <p className="agt-receiver" role="note">
          {noAiText(ai, language) ?? assistantReceiverLine(ai, on, language)}
        </p>
      )}
      {toolsLine && (
        <p className="agt-receiver" role="note">
          {toolsLine}
        </p>
      )}
      <AgentChat {...props} subsystems={on} />
    </>
  );
}
