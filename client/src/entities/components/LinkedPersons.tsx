import { useQuery } from "@tanstack/react-query";
import { api } from "../../core/lib/api.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { SubsystemHitList } from "../../subsystems/components/SubsystemHitList.tsx";
import { subsystemTitle } from "../../subsystems/lib/uiPackages.ts";
import { ENTITY_TEXTS } from "../lib/entityTexts.ts";

/**
 * The persons of the subsystems that link to this person (ADR-0025 decision
 * 15). Without one there is no section, because OrgMe also runs alone.
 */
export function LinkedPersons({ id }: { id: string }) {
  const t = useTexts(ENTITY_TEXTS);
  const language = useLanguage();
  const { data, error } = useQuery({
    queryKey: ["subsystem-persons", id],
    queryFn: () => api.subsystems.persons(id),
    meta: { errorHandledLocally: true },
  });
  const problems = error
    ? [t("linkedFailed")]
    : (data?.problems ?? []).map(({ subsystem, detail }) =>
        t("linkedProblem", {
          name: subsystemTitle(subsystem, language),
          detail,
        }),
      );
  const persons = data?.persons ?? [];
  if (persons.length === 0 && problems.length === 0) return null;
  return (
    <section>
      <h2 className="ui-section-title">{t("linked")}</h2>
      <SubsystemHitList hits={persons} label={t("linked")} />
      {problems.map((text) => (
        <p key={text} className="ui-error" role="alert">
          {text}
        </p>
      ))}
    </section>
  );
}
