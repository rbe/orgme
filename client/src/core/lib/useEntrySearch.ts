import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { EntryType } from "./api.ts";

/**
 * The search of the header finds journal entries only. On these pages the
 * results open while the owner types, because the owner already looks at
 * entries. On every other page that would take the owner away from Rechnungen or
 * Einstellungen, so there only Enter opens them.
 */
const JOURNAL_ROUTES = ["/today", "/todos", "/notes", "/calendar", "/timeline"];

const isJournalRoute = (pathname: string) =>
  JOURNAL_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));

const TYPING_PAUSE_MS = 300;

export type TypeFilter = EntryType | "";

/** The search that the address `/timeline?q=…&type=…` holds, or null. */
function searchOfAddress(pathname: string, search: string) {
  const params = new URLSearchParams(search);
  const text = pathname === "/timeline" ? params.get("q") : null;
  if (text === null) return null;
  return { text, type: (params.get("type") ?? "") as TypeFilter };
}

/** Marks an address that this search opened, and no link. */
const TYPED = { state: { typedSearch: true }, replace: true };

export function useEntrySearch() {
  const navigate = useNavigate();
  const { pathname, search, state } = useLocation();
  const shown = searchOfAddress(pathname, search);
  const [text, setText] = useState(shown?.text ?? "");
  const [type, setType] = useState<TypeFilter>(shown?.type ?? "");
  const [lastAddress, setLastAddress] = useState(pathname + search);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // A link such as a mention brings its own search, and a link away from the
  // results ends it. What the owner types meanwhile stays in the field.
  if (lastAddress !== pathname + search) {
    const hadResults = lastAddress.startsWith("/timeline?");
    setLastAddress(pathname + search);
    if (!state?.typedSearch && (shown || hadResults)) {
      setText(shown?.text ?? "");
      setType(shown?.type ?? "");
    }
  }

  // A new address drops the text that waits.
  useEffect(() => () => clearTimeout(timer.current), [pathname, search]);

  const open = useCallback(
    (wantedText: string, wantedType: TypeFilter) => {
      clearTimeout(timer.current);
      const params = new URLSearchParams({ q: wantedText });
      if (wantedType) params.set("type", wantedType);
      navigate(`/timeline?${params.toString()}`, TYPED);
    },
    [navigate],
  );

  function change(nextText: string, nextType: TypeFilter) {
    setText(nextText);
    setType(nextType);
    clearTimeout(timer.current);
    if (nextText.length <= 1) {
      if (shown) navigate("/timeline", TYPED);
    } else if (isJournalRoute(pathname)) {
      timer.current = setTimeout(
        () => open(nextText, nextType),
        TYPING_PAUSE_MS,
      );
    }
  }

  return {
    text,
    setText: (next: string) => change(next, type),
    type,
    setType: (next: TypeFilter) => change(text, next),
    openResults: () => open(text, type),
  };
}
