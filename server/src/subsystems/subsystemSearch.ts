/**
 * The OrgMe search in the subsystems (rbe/orgme-contract ADR-0001 rule 13,
 * slice 8 of P-4): OrgMe asks `GET /search?q=` of each listed subsystem
 * whose `GET /health` says `"search": true`, with its token, and puts the
 * hits together.
 *
 * A subsystem that does not answer has not started; it gives no hits and no
 * problem. A subsystem that announces search and then answers outside the
 * contract gives a problem with a German text for the owner.
 */

import {
  MAX_SEARCH_HITS,
  SEARCH_PATH,
  type SearchHit,
} from "@rbe/orgme-contract";
import type {
  SubsystemSearchHit,
  SubsystemSearchResult,
} from "../../../shared/src/subsystems/subsystemTypes.ts";
import type { ListedSubsystem } from "./subsystemList.ts";
import { announces, type Caller, callerOf } from "./subsystemCaller.ts";

/** How long OrgMe waits for one answer of a subsystem during a search. */
export const SEARCH_TIMEOUT_MS = 5000;

/** The answer of one subsystem: its hits, a problem text, or nothing when it has not started or has no search. */
type SubsystemAnswer =
  | { kind: "hits"; hits: SubsystemSearchHit[] }
  | { kind: "problem"; detail: string }
  | { kind: "none" };

const NONE: SubsystemAnswer = { kind: "none" };

function problem(detail: string): SubsystemAnswer {
  return { kind: "problem", detail };
}

/**
 * True when `href` stays below the mount place of the UI package: no
 * scheme, no leading slash, and no `..` segment.
 */
export function isRelativeHref(href: string): boolean {
  if (href === "" || href.startsWith("/") || href.startsWith("\\"))
    return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return false;
  const pathPart = href.split(/[?#]/)[0];
  return !pathPart.split("/").includes("..");
}

function isSearchHit(v: unknown): v is SearchHit {
  if (typeof v !== "object" || v === null) return false;
  const hit = v as Record<string, unknown>;
  return (
    typeof hit.title === "string" &&
    typeof hit.text === "string" &&
    typeof hit.href === "string" &&
    isRelativeHref(hit.href)
  );
}

/** The hits of a search body, or `null` when the body is not the shape of rule 13. */
export function hitsOfBody(
  subsystem: string,
  body: unknown,
): SubsystemSearchHit[] | null {
  if (typeof body !== "object" || body === null) return null;
  const hits = (body as { hits?: unknown }).hits;
  if (!Array.isArray(hits) || !hits.every(isSearchHit)) return null;
  return hits.slice(0, MAX_SEARCH_HITS).map((h) => ({
    subsystem,
    title: h.title,
    text: h.text,
    href: h.href,
  }));
}

async function searchAnswer(
  name: string,
  caller: Caller,
  q: string,
): Promise<SubsystemAnswer> {
  const url = `${caller.base}${SEARCH_PATH}?q=${encodeURIComponent(q)}`;
  const answer = await fetch(url, caller.init);
  if (answer.status !== 200) {
    await answer.body?.cancel();
    return problem(`GET /search antwortet mit Status ${answer.status}.`);
  }
  const hits = hitsOfBody(name, await answer.json().catch(() => null));
  if (hits === null)
    return problem("GET /search antwortet nicht im Format des Vertrags.");
  return { kind: "hits", hits };
}

/** The answer of one subsystem. Never throws. */
export async function searchSubsystem(
  dataRoot: string,
  entry: ListedSubsystem,
  q: string,
  timeoutMs = SEARCH_TIMEOUT_MS,
): Promise<SubsystemAnswer> {
  let caller: Caller | null;
  try {
    caller = callerOf(dataRoot, entry, timeoutMs);
  } catch (e) {
    return problem((e as Error).message);
  }
  if (caller === null) return NONE;
  try {
    if (!(await announces(caller, "search"))) return NONE;
  } catch {
    // No answer on the address: the subsystem has not started.
    return NONE;
  }
  try {
    return await searchAnswer(entry.name, caller, q);
  } catch {
    return problem("GET /search antwortet nicht.");
  }
}

/** The hits of every listed subsystem that announces search, asked at the same time, in the order of the list. */
export async function searchSubsystems(
  dataRoot: string,
  list: readonly ListedSubsystem[],
  q: string,
  timeoutMs = SEARCH_TIMEOUT_MS,
): Promise<SubsystemSearchResult> {
  const answers = await Promise.all(
    list.map((entry) => searchSubsystem(dataRoot, entry, q, timeoutMs)),
  );
  const result: SubsystemSearchResult = { hits: [], problems: [] };
  answers.forEach((answer, i) => {
    if (answer.kind === "hits") result.hits.push(...answer.hits);
    if (answer.kind === "problem")
      result.problems.push({ subsystem: list[i].name, detail: answer.detail });
  });
  return result;
}
