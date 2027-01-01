/**
 * The OrgMe search in the subsystems (rbe/orgme-contract ADR-0001 rule 13,
 * slice 8 of P-4): the hits of `GET /search?q=` of each subsystem that
 * announces search, put together.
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
import { askSubsystems, isRelativeHref } from "./subsystemAsk.ts";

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

/** The hits of every listed subsystem that announces search, in the order of the list. */
export async function searchSubsystems(
  dataRoot: string,
  list: readonly ListedSubsystem[],
  q: string,
): Promise<SubsystemSearchResult> {
  const { rows, problems } = await askSubsystems(dataRoot, list, {
    flag: "search",
    route: SEARCH_PATH,
    query: `q=${encodeURIComponent(q)}`,
    rowsOfBody: hitsOfBody,
  });
  return { hits: rows, problems };
}
