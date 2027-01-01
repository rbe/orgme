import { useQuery } from "@tanstack/react-query";
import { api } from "../../core/lib/api.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { SUBSYSTEM_TEXTS } from "../lib/subsystemTexts.ts";
import { subsystemTitle } from "../lib/uiPackages.ts";
import { SubsystemHitList } from "./SubsystemHitList.tsx";

/**
 * The hits of the OrgMe search in the subsystems (slice 8 of P-4, rule 13
 * of rbe/orgme-contract). A subsystem whose search answers outside the
 * contract shows one line.
 */
export function SubsystemSearchHits({ q }: { q: string }) {
  const t = useTexts(SUBSYSTEM_TEXTS);
  const language = useLanguage();
  const { data } = useQuery({
    queryKey: ["subsystem-search", q],
    queryFn: () => api.subsystems.search(q),
    enabled: q.length > 1,
  });
  if (!data || (data.hits.length === 0 && data.problems.length === 0))
    return null;
  return (
    <section className="timeline-day" aria-label={t("hits")}>
      <h2 className="timeline-day-head">
        {t("hits")}
        <span className="timeline-day-count">{data.hits.length}</span>
      </h2>
      <SubsystemHitList hits={data.hits} label={t("hits")} />
      {data.problems.map((p) => (
        <p key={p.subsystem} className="ui-error" role="alert">
          {t("searchProblem", {
            name: subsystemTitle(p.subsystem, language),
            detail: p.detail,
          })}
        </p>
      ))}
    </section>
  );
}
