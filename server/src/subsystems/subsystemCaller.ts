/**
 * How the OrgMe server calls a listed subsystem for an optional route of
 * rbe/orgme-contract (rule 13 search, rule 14 timeline, rules 15 and 16
 * export and import, rule 17 tools, rule 19 persons): the pinned
 * certificate, the token, and a time limit. Then the flag of that route in
 * `GET /health`.
 */

import { type ListedSubsystem, subsystemBase } from "./subsystemList.ts";
import { pinnedDispatcher } from "./subsystemCertificate.ts";
import { authorizationHeader, readSubsystemToken } from "./subsystemToken.ts";

/** The address in front of the routes of a subsystem (origin and path) and the options of each call to it. */
export interface Caller {
  base: string;
  init: RequestInit;
}

/** How OrgMe calls `entry`, or `null` when it has no certificate file and so has not started. */
export function callerOf(
  dataRoot: string,
  entry: ListedSubsystem,
  timeoutMs: number,
): Caller | null {
  const dispatcher = pinnedDispatcher(dataRoot, entry.name);
  if (dispatcher === null) return null;
  const headers = authorizationHeader(readSubsystemToken(dataRoot, entry.name));
  const init = {
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
    dispatcher,
  } as RequestInit;
  return { base: subsystemBase(entry), init };
}

/** True when `GET /health` of the subsystem answers 200 with `flag` set to `true`. */
export async function announces(
  caller: Caller,
  flag: "search" | "timeline" | "export" | "import" | "tools" | "persons",
): Promise<boolean> {
  const answer = await fetch(`${caller.base}/health`, caller.init);
  if (answer.status !== 200) {
    await answer.body?.cancel();
    return false;
  }
  const body: unknown = await answer.json().catch(() => null);
  return (
    typeof body === "object" &&
    body !== null &&
    (body as Record<string, unknown>)[flag] === true
  );
}
