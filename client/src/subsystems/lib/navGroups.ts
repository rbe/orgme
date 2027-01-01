import type { SubsystemNavGroup } from "@rbe/orgme-contract";
import type { SubsystemStatus } from "../../core/lib/api.ts";
import { translator, type Language } from "../../core/lib/language.ts";
import { SUBSYSTEM_TEXTS } from "./subsystemTexts.ts";
import { subsystemNavGroup, subsystemPagePath } from "./uiPackages.ts";

/**
 * One sidebar group for each listed subsystem, in the order of
 * `subsystems.json` (ADR-0026 decision 6). A subsystem with a UI package gets
 * the group of that package in the language of OrgMe, with each href below
 * `/subsystems/<name>`.
 * Without a UI package, its group has one item: its status page.
 */
export function subsystemNavGroups(
  subsystems: readonly SubsystemStatus[],
  language: Language,
): SubsystemNavGroup[] {
  return subsystems.map((s) => {
    const group = subsystemNavGroup(s.name, language);
    if (group) {
      return {
        id: `subsystem-${s.name}`,
        title: group.title,
        items: group.items.map((item) => ({
          ...item,
          href: subsystemPagePath(s.name, item.href),
        })),
      };
    }
    return statusGroup(s, language);
  });
}

function statusGroup(
  s: SubsystemStatus,
  language: Language,
): SubsystemNavGroup {
  return {
    id: `subsystem-${s.name}`,
    title: s.name,
    items: [
      {
        id: `subsystem-${s.name}-status`,
        label: translator(SUBSYSTEM_TEXTS, language)(s.state),
        href: `/subsystems/${s.name}`,
      },
    ],
  };
}
