import type {
  SubsystemLanguage,
  SubsystemNavGroup,
  SubsystemUiPackage,
} from "@rbe/orgme-contract";
import { financeUi } from "@rbe/finance/ui";
import { dashboardUi } from "dashboard/ui";
import { emailtodiskUi } from "emailtodisk/ui";
import { erechnungUi } from "erechnung/ui";
import { ernaehrungUi } from "ernaehrung/ui";
import { reelboxUi } from "reelbox/ui";

/**
 * The UI packages that OrgMe builds in, by the name of the subsystem
 * (ADR-0026 decision 7, rule 9 of rbe/orgme-contract). A listed subsystem
 * without an entry here shows only its status page.
 */
export const UI_PACKAGES: Readonly<
  Partial<Record<string, SubsystemUiPackage>>
> = {
  dashboard: dashboardUi,
  emailtodisk: emailtodiskUi,
  erechnung: erechnungUi,
  ernaehrung: ernaehrungUi,
  finance: financeUi,
  reelbox: reelboxUi,
};

/** The route of the OrgMe server that forwards to the API of a subsystem (ADR-0025 decision 4). */
export function subsystemApiBase(name: string): string {
  return `/api/subsystems/${encodeURIComponent(name)}`;
}

/** The group of a subsystem in the bar, or undefined without a UI package. */
export function subsystemNavGroup(
  name: string,
  language: SubsystemLanguage,
): SubsystemNavGroup | undefined {
  const ui = UI_PACKAGES[name];
  return ui?.navGroups?.[language] ?? ui?.navGroup;
}

/** The title of the group of a subsystem in the bar, or its name without a UI package. */
export function subsystemTitle(
  name: string,
  language: SubsystemLanguage,
): string {
  return subsystemNavGroup(name, language)?.title ?? name;
}

/** The OrgMe path of a page of a UI package. `path` is relative to the mount place. */
export function subsystemPagePath(name: string, path: string): string {
  const rest = path.replace(/^\/+|\/+$/g, "");
  // The mount place ends with "/", so that a relative link of a page, such as
  // "person?name=...", resolves below `/subsystems/<name>/`.
  return rest ? `/subsystems/${name}/${rest}` : `/subsystems/${name}/`;
}

/** The page of a UI package whose path is `path`, or undefined. */
export function findSubsystemRoute(ui: SubsystemUiPackage, path: string) {
  const wanted = path.replace(/^\/+|\/+$/g, "");
  return ui.routes.find((r) => r.path.replace(/^\/+|\/+$/g, "") === wanted);
}
