/**
 * The OrgMe timeline in the subsystems (rbe/orgme-contract ADR-0001 rule 14,
 * ADR-0025 decision 13): the items of `GET /timeline?from=&to=` of each
 * subsystem that announces a timeline, put together.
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
import { askSubsystems, isRelativeHref } from "./subsystemAsk.ts";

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

/** The items of every listed subsystem that announces a timeline for the days `from` to `to`, newest day first. */
export async function timelineOfSubsystems(
  dataRoot: string,
  list: readonly ListedSubsystem[],
  from: string,
  to: string,
): Promise<SubsystemTimelineResult> {
  const { rows, problems } = await askSubsystems(dataRoot, list, {
    flag: "timeline",
    route: TIMELINE_PATH,
    query: `from=${from}&to=${to}`,
    rowsOfBody: itemsOfBody,
  });
  rows.sort((a, b) => b.date.localeCompare(a.date));
  return { items: rows, problems };
}
