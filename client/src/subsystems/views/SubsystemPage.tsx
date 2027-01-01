import { Navigate, useLocation, useParams } from "react-router-dom";
import { useMemo } from "react";
import { DesignView } from "../../core/components/DesignView.tsx";
import { useLanguage } from "../../core/lib/language.ts";
import { persons } from "../lib/persons.ts";
import { sendToOf } from "../lib/sendTo.ts";
import { useSubsystems } from "../lib/useSubsystems.ts";
import {
  UI_PACKAGES,
  findSubsystemRoute,
  subsystemApiBase,
  subsystemPagePath,
} from "../lib/uiPackages.ts";
import { SubsystemStatus } from "./SubsystemStatus.tsx";

/**
 * A page below `/subsystems/<name>`. When the subsystem has a UI package and
 * answers, the page of that package shows, with the forwarding route of the
 * OrgMe server as `apiBase` (ADR-0026 decision 7). Otherwise the status page
 * shows, with how to start the subsystem (ADR-0025 decision 9). When the
 * subsystem gives records and another one takes them, the page also gets
 * `sendTo` (decision 14). Each page gets `persons` (decision 15), the language
 * of OrgMe, its margins, and the styles of plain elements (rule 9 of
 * rbe/orgme-contract).
 *
 * The first page of a UI package is at `/subsystems/<name>/`. Without the
 * last "/", the browser resolves a relative link of that page, such as
 * "person?name=...", to `/subsystems/person`, so the page moves there first.
 */
export function SubsystemPage() {
  const { name = "", "*": rest = "" } = useParams();
  const { pathname, search } = useLocation();
  const { data } = useSubsystems();
  const subsystem = data?.subsystems.find((s) => s.name === name);
  const ui = UI_PACKAGES[name];
  const language = useLanguage();
  const sendTo = useMemo(
    () => sendToOf(name, data?.subsystems ?? [], language),
    [name, data, language],
  );

  if (ui && rest === "" && !pathname.endsWith("/")) {
    return <Navigate replace to={subsystemPagePath(name, "") + search} />;
  }
  const route = ui ? findSubsystemRoute(ui, rest) : undefined;
  if (!route || subsystem?.state !== "started") return <SubsystemStatus />;
  const { Page } = route;
  return (
    <DesignView>
      <div className="subsystem-view">
        <Page
          apiBase={subsystemApiBase(name)}
          language={language}
          sendTo={sendTo}
          persons={persons}
        />
      </div>
    </DesignView>
  );
}
