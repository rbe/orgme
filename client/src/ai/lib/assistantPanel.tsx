import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

// One global assistant panel (ADR-0007). The header button and any view's
// „Assistent fragen“ button open the same panel; closing it returns focus to
// the element that was focused when it opened.

import {
  AssistantPanelContext,
  type AssistantRequest,
} from "./useAssistantPanel.ts";

export function AssistantPanelProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);

  const openPanel = useCallback(() => {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement ? active : null;
    setOpen(true);
  }, []);

  const closePanel = useCallback(() => setOpen(false), []);

  // The capture bar hands a request over (ADR-0007 decision 10); `AgentChat`
  // sends it as its next turn and then clears it.
  const [request, setRequest] = useState<AssistantRequest | null>(null);
  const nextRequestId = useRef(1);
  const ask = useCallback(
    (text: string) => {
      setRequest({ id: nextRequestId.current++, text });
      openPanel();
    },
    [openPanel],
  );
  const requestSent = useCallback(
    (id: number) => setRequest((r) => (r?.id === id ? null : r)),
    [],
  );

  // Focus returns once the panel has left the page, so it is not lost with it.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) {
      const target = opener.current;
      opener.current = null;
      if (target?.isConnected) target.focus();
    }
    wasOpen.current = open;
  }, [open]);

  const value = useMemo(
    () => ({ open, openPanel, closePanel, request, ask, requestSent }),
    [open, openPanel, closePanel, request, ask, requestSent],
  );
  return (
    <AssistantPanelContext.Provider value={value}>
      {children}
    </AssistantPanelContext.Provider>
  );
}
