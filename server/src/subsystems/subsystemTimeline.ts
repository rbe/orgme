/**
 * The OrgMe timeline in the subsystems (rbe/orgme-contract ADR-0001 rule 14,
 * ADR-0025 decision 13): OrgMe asks `GET /timeline?from=&to=` of each listed
 * subsystem whose `GET /health` says `"timeline": true`, with its token, and
 * puts the items together.
 *
 * A subsystem that does not answer has not started; it gives no items and no
 * problem. A subsystem that announces a timeline and then answers outside
 * the contract gives a problem with a German text for the owner.
 */

import {
  MAX_TIMELINE_ITEMS,
  TIMELINE_PATH,
  type TimelineItem,
} from "@rbe/orgme-contract";
import type {
  SubsystemTimelineItem,
  SubsystemTimelineResult,
} from "../../../shared/src/subsystems/subsystemTypes.ts";
import { isDateKey } from "../../../shared/src/kernel/dateKey.ts";
import type { ListedSubsystem } from "./subsystemList.ts";
import { announces, type Caller, callerOf } from "./subsystemCaller.ts";
import { isRelativeHref, SEARCH_TIMEOUT_MS } from "./subsystemSearch.ts";

/** The answer of one subsystem: its items, a problem text, or nothing when it has not started or has no timeline. */
type SubsystemAnswer =
  | { kind: "items"; items: SubsystemTimelineItem[] }
  | { kind: "problem"; detail: string }
  | { kind: "none" };

const NONE: SubsystemAnswer = { kind: "none" };

function problem(detail: string): SubsystemAnswer {
  return { kind: "problem", detail };
}

function isTimelineItem(v: unknown): v is TimelineItem {
  if (typeof v !== "object" || v === null) return false;
  const item = v as Record<string, unknown>;
  return (
    isDateKey(item.date) &&
    typeof item.title === "string" &&
    typeof item.text === "string" &&
    typeof item.href === "string" &&
    isRelativeHref(item.href)
  );
}

/** The items of a timeline body, or `null` when the body is not the shape of rule 14. */
export function itemsOfBody(
  subsystem: string,
  body: unknown,
): SubsystemTimelineItem[] | null {
  if (typeof body !== "object" || body === null) return null;
  const items = (body as { items?: unknown }).items;
  if (!Array.isArray(items) || !items.every(isTimelineItem)) return null;
  return items.slice(0, MAX_TIMELINE_ITEMS).map((i) => ({
    subsystem,
    date: i.date,
    title: i.title,
    text: i.text,
    href: i.href,
  }));
}

async function timelineAnswer(
  name: string,
  caller: Caller,
  from: string,
  to: string,
): Promise<SubsystemAnswer> {
  const url = `${caller.base}${TIMELINE_PATH}?from=${from}&to=${to}`;
  const answer = await fetch(url, caller.init);
  if (answer.status !== 200) {
    await answer.body?.cancel();
    return problem(`GET /timeline antwortet mit Status ${answer.status}.`);
  }
  const items = itemsOfBody(name, await answer.json().catch(() => null));
  if (items === null)
    return problem("GET /timeline antwortet nicht im Format des Vertrags.");
  return { kind: "items", items };
}

/** The answer of one subsystem for the days `from` to `to`. Never throws. */
export async function timelineOfSubsystem(
  dataRoot: string,
  entry: ListedSubsystem,
  from: string,
  to: string,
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
    if (!(await announces(caller, "timeline"))) return NONE;
  } catch {
    // No answer on the address: the subsystem has not started.
    return NONE;
  }
  try {
    return await timelineAnswer(entry.name, caller, from, to);
  } catch {
    return problem("GET /timeline antwortet nicht.");
  }
}

/** The items of every listed subsystem that announces a timeline, asked at the same time, newest day first. */
export async function timelineOfSubsystems(
  dataRoot: string,
  list: readonly ListedSubsystem[],
  from: string,
  to: string,
  timeoutMs = SEARCH_TIMEOUT_MS,
): Promise<SubsystemTimelineResult> {
  const answers = await Promise.all(
    list.map((entry) =>
      timelineOfSubsystem(dataRoot, entry, from, to, timeoutMs),
    ),
  );
  const result: SubsystemTimelineResult = { items: [], problems: [] };
  answers.forEach((answer, i) => {
    if (answer.kind === "items") result.items.push(...answer.items);
    if (answer.kind === "problem")
      result.problems.push({ subsystem: list[i].name, detail: answer.detail });
  });
  result.items.sort((a, b) => b.date.localeCompare(a.date));
  return result;
}
