import type { SubsystemTimelineItem } from "../../core/lib/api.ts";
import { useTexts } from "../../core/lib/language.ts";
import { SUBSYSTEM_TEXTS } from "../lib/subsystemTexts.ts";
import { SubsystemHitList } from "./SubsystemHitList.tsx";

/**
 * The records of the subsystems on one day of the timeline (ADR-0025
 * decision 13, rule 14 of rbe/orgme-contract).
 */
export function SubsystemTimelineItems({
  items,
}: {
  items: readonly SubsystemTimelineItem[];
}) {
  const t = useTexts(SUBSYSTEM_TEXTS);
  return <SubsystemHitList hits={items} label={t("records")} />;
}
