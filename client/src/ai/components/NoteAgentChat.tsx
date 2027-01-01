import type { ComponentProps } from "react";
import { AgentChat } from "./AgentChat.tsx";
import { assistantReceiverLine, noAiText } from "../lib/aiReceiver.ts";
import { useLanguage } from "../../core/lib/language.ts";
import { useAiState } from "../lib/useAiState.ts";
import { useAssistantSubsystems } from "../lib/useAssistantSubsystems.ts";

/**
 * The chat about one entry. It names who receives the questions (ADR-0007
 * decision 6), so it waits until the switches of the subsystems are known.
 */
export function NoteAgentChat(props: ComponentProps<typeof AgentChat>) {
  const language = useLanguage();
  const { data: ai } = useAiState();
  const subsystems = useAssistantSubsystems();
  if (!subsystems) return null;
  const { on } = subsystems;
  return (
    <>
      {ai && (
        <p className="agt-receiver" role="note">
          {noAiText(ai, language) ?? assistantReceiverLine(ai, on, language)}
        </p>
      )}
      <AgentChat {...props} subsystems={on} />
    </>
  );
}
