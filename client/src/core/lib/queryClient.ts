import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { SESSION_KEY } from "../../access/session.ts";
import { reportReadError, reportWriteError } from "./writeErrors.ts";

const errMsg = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * The app's QueryClient (ORGME-SILENT-WRITES).
 *
 * A **global `MutationCache.onError`** is the safety net: it fires for every
 * rejected mutation in the app, before the mutation's own `onError` and before
 * any handler passed at `mutate()` time (query-core 5.98.0 `mutation.js`
 * `execute()` — `mutationCache.config.onError` is awaited first). So a view
 * that forgets to handle a write failure still surfaces one, and the net
 * covers mutation number 27 the day it is written, without anyone
 * remembering to wire it.
 *
 * Views that already render the failure themselves opt out with
 * `meta: { errorHandledLocally: true }` — see `WriteErrorMeta` for why the
 * opt-out cannot be detected from `mutation.options.onError`.
 *
 * A **global `QueryCache.onError`** does the same for reads
 * (ORGME-UNREADABLE-READ-VIEWS): it fires once a query has failed for good
 * (after its retry), so a view whose data file is unreadable says so instead
 * of rendering empty. A query that is not a read of stored data but a
 * computation of the user's typed input renders its own refusal and opts out
 * with the same `meta: { errorHandledLocally: true }`. Every query of stored
 * data reports.
 *
 * Extracted from `main.tsx` so tests can exercise the real wiring rather than
 * a hand-built copy of it.
 */
export function createAppQueryClient(): QueryClient {
  // A request can fail because the sign-in ended, so the page asks again
  // (ADR-0004 decision 12). The session query itself never starts this.
  const checkSession = () =>
    void client.invalidateQueries({ queryKey: SESSION_KEY });
  const client = new QueryClient({
    defaultOptions: {
      // OrgMe runs on this machine, so it answers without a network too.
      queries: { staleTime: 10_000, retry: 1, networkMode: "always" },
      mutations: { networkMode: "always" },
    },
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.queryKey[0] === SESSION_KEY[0]) return;
        checkSession();
        if (query.meta?.errorHandledLocally) return;
        reportReadError(errMsg(error));
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        checkSession();
        if (mutation.meta?.errorHandledLocally) return;
        reportWriteError(errMsg(error));
      },
    }),
  });
  return client;
}
