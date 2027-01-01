/**
 * Global store for **failed writes** (ORGME-SILENT-WRITES).
 *
 * Every rejected `useMutation` lands here via the `MutationCache.onError`
 * configured in `createAppQueryClient` (`core/lib/queryClient.ts`), and
 * `WriteErrorAlerts` (rendered once by `Layout`) renders whatever is in here.
 * A view therefore cannot produce a *silent* failed write by forgetting an
 * `onError` — forgetting one now yields the generic global message instead of
 * nothing at all.
 *
 * Deliberately a plain module-level store rather than React state or a
 * context: the reporter is the QueryClient, which is constructed outside the
 * React tree in `main.tsx`. Consumers subscribe with `useSyncExternalStore`.
 *
 * Failed **reads** land here too (ORGME-UNREADABLE-READ-VIEWS), from the
 * `QueryCache.onError` in the same file: a view whose data file could not be
 * read used to render as if it were empty. They carry `kind: "read"` so the
 * surface can say "nicht geladen" instead of "nicht gespeichert".
 */

/**
 * `meta` accepted by `useMutation`, and by `useQuery` for a query that
 * computes from typed input. Typed globally through the TanStack
 * `Register` augmentation at the bottom of this file, so a typo in the opt-out
 * key is a compile error rather than a silently ignored object.
 */
export type WriteErrorMeta = {
  /**
   * Set on a mutation whose own view already renders the failure (an
   * `InlineAlert` beside the form). The global surface skips it, so the user
   * never sees one failure reported twice.
   *
   * This **must** be `meta` and must not be inferred from
   * `mutation.options.onError`. A handler passed at call time —
   * `mutate(vars, { onError })`, which is exactly how `Einstellungen.setCats`
   * reports — is stored in the MutationObserver's private `#mutateOptions` and
   * never copied into `mutation.options` (verified against query-core 5.98.0,
   * `mutationObserver.js`). An options-sniffing check would therefore miss
   * precisely the call sites that do the right thing. `meta` is also
   * greppable, which `onError` identity is not.
   */
  errorHandledLocally?: boolean;
};

/** How long an untouched message stays on screen before it self-clears. */
export const WRITE_ERROR_TTL_MS = 12_000;

/**
 * Distinct messages shown at once. Identical messages collapse into one entry
 * with a counter, so a user hammering a broken "Speichern" button gets
 * `(3×)` rather than three stacked cards; distinct failures beyond this cap
 * collapse into a single "und N weitere" line.
 */
export const MAX_WRITE_ERRORS = 3;

export interface WriteErrorEntry {
  /** German reason from `errMsg` — with `kind`, the collapse key. */
  message: string;
  /** A failed write (mutation) or a failed read (query). */
  kind: "write" | "read";
  /** Occurrences of this identical message since the surface was last empty. */
  count: number;
  /** Epoch ms after which this entry self-clears. */
  expiresAt: number;
}

export interface WriteErrorState {
  entries: WriteErrorEntry[];
  /** Distinct messages dropped because the cap was already reached. */
  overflow: number;
}

const EMPTY: WriteErrorState = { entries: [], overflow: 0 };

let state: WriteErrorState = EMPTY;
const listeners = new Set<() => void>();

function setState(next: WriteErrorState): void {
  state = next;
  // Copy first: a listener that unsubscribes during notification (React does
  // this on unmount) would otherwise mutate the set being iterated.
  for (const l of [...listeners]) l();
}

/**
 * `useSyncExternalStore` compares snapshots by identity and re-renders
 * forever if this ever returns a fresh object, so `state` is replaced only
 * when something actually changed.
 */
export function getWriteErrorState(): WriteErrorState {
  return state;
}

export function subscribeWriteErrors(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Record one failed write. Called from the `MutationCache.onError`. */
export function reportWriteError(
  message: string,
  now: number = Date.now(),
  kind: WriteErrorEntry["kind"] = "write",
): void {
  const expiresAt = now + WRITE_ERROR_TTL_MS;
  const existing = state.entries.findIndex(
    (e) => e.message === message && e.kind === kind,
  );

  if (existing !== -1) {
    const entries = state.entries.slice();
    const prev = entries[existing]!;
    entries[existing] = { ...prev, count: prev.count + 1, expiresAt };
    setState({ ...state, entries });
    return;
  }

  if (state.entries.length >= MAX_WRITE_ERRORS) {
    setState({ ...state, overflow: state.overflow + 1 });
    return;
  }

  setState({
    ...state,
    entries: [...state.entries, { message, kind, count: 1, expiresAt }],
  });
}

/** Record one failed read. Called from the `QueryCache.onError`. */
export function reportReadError(
  message: string,
  now: number = Date.now(),
): void {
  reportWriteError(message, now, "read");
}

/** Drop everything — the dismiss button, and test teardown. */
export function clearWriteErrors(): void {
  if (state === EMPTY) return;
  setState(EMPTY);
}

/** Remove entries whose TTL has run out. No-op (and no notify) otherwise. */
export function pruneWriteErrors(now: number = Date.now()): void {
  const entries = state.entries.filter((e) => e.expiresAt > now);
  if (entries.length === state.entries.length) return;
  setState(entries.length === 0 ? EMPTY : { ...state, entries });
}

/**
 * Push every TTL back. Used when the user stops interacting with the surface
 * (pointer leaves, focus leaves): a message must not disappear *while* it is
 * being read or while its dismiss button holds focus.
 */
export function extendWriteErrors(now: number = Date.now()): void {
  if (state.entries.length === 0) return;
  setState({
    ...state,
    entries: state.entries.map((e) => ({
      ...e,
      expiresAt: now + WRITE_ERROR_TTL_MS,
    })),
  });
}

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: WriteErrorMeta;
    queryMeta: WriteErrorMeta;
  }
}
