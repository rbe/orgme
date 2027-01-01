import { createContext, useContext } from "react";

/** A text that another part of OrgMe hands to the assistant as its next turn. */
export interface AssistantRequest {
  id: number;
  text: string;
}

export interface AssistantPanelState {
  open: boolean;
  /** Opens the panel and remembers the focused element to return to. */
  openPanel: () => void;
  /** Closes the panel and returns focus to the element that opened it. */
  closePanel: () => void;
  /** The handed-over text that the assistant has not sent yet. */
  request: AssistantRequest | null;
  /** Opens the panel and hands `text` to the assistant as its next turn. */
  ask: (text: string) => void;
  /** The assistant sent the request with this id. */
  requestSent: (id: number) => void;
}

export const AssistantPanelContext = createContext<AssistantPanelState | null>(
  null,
);

export function useAssistantPanel(): AssistantPanelState {
  const ctx = useContext(AssistantPanelContext);
  if (!ctx)
    throw new Error("useAssistantPanel needs an AssistantPanelProvider");
  return ctx;
}
