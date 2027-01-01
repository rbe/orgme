import { useId } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Btn } from "@rbe/orgme-ui";
import type { AiState } from "../../../../shared/src/ai/aiTypes.ts";
import { useTexts } from "../../core/lib/language.ts";
import { SETTINGS_TEXTS } from "../../settings/lib/settingsTexts.ts";
import { chooseModelOfOrgMe, modelsOfOrgMe } from "../lib/aiServiceSettings.ts";
import { AI_STATE_QUERY_KEY } from "../lib/useAiState.ts";

/**
 * The model of the AI that OrgMe asks. The choice is stored in the AI service
 * at once. The models of a local provider load with the page. An external host
 * gets a request only when the owner presses the button (ADR-0025 decision 12).
 */
export function ModelChoice({ ai }: { ai: AiState }) {
  const t = useTexts(SETTINGS_TEXTS);
  const id = useId();
  const qc = useQueryClient();
  const models = useQuery({
    queryKey: ["ai", "models", ai.provider, ai.host],
    queryFn: modelsOfOrgMe,
    enabled: !ai.external,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    meta: { errorHandledLocally: true },
  });
  const choose = useMutation({
    mutationFn: chooseModelOfOrgMe,
    onSettled: () => qc.invalidateQueries({ queryKey: AI_STATE_QUERY_KEY }),
    meta: { errorHandledLocally: true },
  });

  const chosen = (choose.isPending ? choose.variables : ai.model) ?? "";
  const offered = models.data ?? [];
  const names = offered.includes(chosen) ? offered : [chosen, ...offered];

  return (
    <div className="settings-field">
      <label className="settings-label" htmlFor={id}>
        {t("model")}
      </label>
      <p id={`${id}-hint`} className="settings-hint">
        {t("modelHint")}
      </p>
      <div className="design-view-actions">
        <select
          id={id}
          value={chosen}
          disabled={choose.isPending || offered.length === 0}
          onChange={(e) => choose.mutate(e.target.value)}
          aria-describedby={`${id}-hint`}
        >
          {names.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <Btn variant="secondary" onClick={() => void models.refetch()}>
          {ai.external
            ? t("loadModelsFrom", { host: ai.host ?? "" })
            : t("loadModels")}
        </Btn>
      </div>
      <p role="status" className="settings-hint">
        {models.isFetching && t("modelsLoading")}
        {models.isError && !models.isFetching && t("modelsFailed")}
        {models.data?.length === 0 && t("noModel")}
        {choose.isError && t("modelNotSaved")}
      </p>
    </div>
  );
}
