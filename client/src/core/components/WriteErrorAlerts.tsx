import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, X } from "lucide-react";
import { useTexts } from "../lib/language.ts";
import { SHELL_TEXTS } from "../lib/shellTexts.ts";
import {
  clearWriteErrors,
  extendWriteErrors,
  getWriteErrorState,
  pruneWriteErrors,
  subscribeWriteErrors,
} from "../lib/writeErrors.ts";

/**
 * The app-wide surface for **failed writes** (ORGME-SILENT-WRITES) and,
 * since ORGME-UNREADABLE-READ-VIEWS, failed reads.
 *
 * Rendered exactly once, by `Layout`, so it covers every route without each module wiring
 * anything. It is fed by the global `MutationCache.onError` in
 * `core/lib/queryClient.ts`, not by props.
 *
 * `role="alert"` (assertive), not `role="status"` (polite): a write was
 * rejected and the user's data is *not* on disk. They are typically about to
 * close the dialog or navigate away believing it saved, so the announcement
 * has to interrupt rather than wait for a pause in speech. `role="alert"`
 * announces without moving focus, which is what keeps this from stealing the
 * caret out of the form the user is still editing.
 *
 * The live region is mounted permanently (empty when there is nothing to
 * say). Screen readers only announce mutations of a live region that already
 * existed when the text arrived; a region that appears together with its
 * first message is routinely missed.
 *
 * Positioned `fixed` on purpose: most writes here are started from inside a
 * modal, and an in-flow banner would sit behind the modal scrim exactly when
 * it matters most.
 */
export function WriteErrorAlerts() {
  const t = useTexts(SHELL_TEXTS);
  const { entries, overflow } = useSyncExternalStore(
    subscribeWriteErrors,
    getWriteErrorState,
    getWriteErrorState,
  );

  const cardRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  /** Where focus was before it entered the card, to put it back on dismiss. */
  const cameFromRef = useRef<HTMLElement | null>(null);
  /** Set by `dismiss` only when focus was inside; consumed after unmount. */
  const restoreRef = useRef<HTMLElement | null>(null);

  // Auto-clear is paused while the user is reading or has tabbed in — a
  // message must not vanish mid-sentence, and must never disappear while its
  // own dismiss button holds focus (that would drop focus to <body>).
  const held = hovered || focused;

  useEffect(() => {
    if (held || entries.length === 0) return;
    const soonest = Math.min(...entries.map((e) => e.expiresAt));
    const timer = setTimeout(
      () => pruneWriteErrors(),
      Math.max(0, soonest - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [entries, held]);

  // Leaving the card restarts the clock, so a message read halfway through
  // still gets its full lifetime after the pointer moves away.
  const heldRef = useRef(false);
  useEffect(() => {
    if (heldRef.current && !held) extendWriteErrors();
    heldRef.current = held;
  }, [held]);

  // Focus is restored *after* the card has unmounted; calling `.focus()`
  // inside the click handler would be undone by the unmount that follows it.
  useEffect(() => {
    if (entries.length > 0) return;
    const el = restoreRef.current;
    restoreRef.current = null;
    if (el?.isConnected) el.focus();
  }, [entries.length]);

  function dismiss() {
    const inside = cardRef.current?.contains(document.activeElement);
    // Only pull focus back when the user was *in* the card (keyboard); a
    // mouse click should leave focus wherever it already was.
    if (inside) restoreRef.current = cameFromRef.current;
    cameFromRef.current = null;
    setHovered(false);
    setFocused(false);
    clearWriteErrors();
  }

  const total = entries.reduce((n, e) => n + e.count, 0) + overflow;
  const hasRead = entries.some((e) => e.kind === "read");
  const hasWrite = entries.some((e) => e.kind === "write");
  // Failed reads share this surface (ORGME-UNREADABLE-READ-VIEWS); the title
  // says which kind of failure the card holds.
  const title =
    hasRead && hasWrite
      ? t("loadAndSaveFailed")
      : hasRead
        ? t("loadFailed")
        : total === 1
          ? t("saveFailed")
          : t("savesFailed", { count: total });

  return (
    <div className="design-view owe-region" role="alert">
      {entries.length > 0 && (
        <div
          ref={cardRef}
          className="owe-card"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocus={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) {
              cameFromRef.current = e.relatedTarget as HTMLElement | null;
            }
            setFocused(true);
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            // Scoped to the card: Escape only dismisses this when focus is
            // already inside it, so it never competes with the Escape that
            // closes an open modal or the phone navigation drawer.
            e.stopPropagation();
            e.preventDefault();
            dismiss();
          }}
        >
          <AlertTriangle
            size={16}
            strokeWidth={2}
            className="owe-icon"
            aria-hidden="true"
          />
          <div className="owe-body">
            <p className="owe-title">{title}</p>
            <ul className="owe-list">
              {entries.map((e) => (
                <li key={e.message} className="owe-item">
                  {e.message}
                  {e.count > 1 && (
                    <span className="owe-count"> ({e.count}×)</span>
                  )}
                </li>
              ))}
            </ul>
            {overflow > 0 && (
              <p className="owe-more">
                {overflow === 1 ? t("oneMore") : t("more", { count: overflow })}
              </p>
            )}
            <p className="owe-hint">{t("tryAgain")}</p>
          </div>
          <button
            type="button"
            className="owe-close"
            onClick={dismiss}
            aria-label={t(total === 1 ? "closeMessage" : "closeMessages")}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
