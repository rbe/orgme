import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { AiSettingsPage } from "@rbe/orgme-ai/ui";
import { Btn, Card } from "@rbe/orgme-ui";
import type { AiState } from "../../../../shared/src/ai/aiTypes.ts";
import { noAiText } from "../../ai/lib/aiReceiver.ts";
import { AI_STATE_QUERY_KEY, useAiState } from "../../ai/lib/useAiState.ts";
import {
  AI_TOOLS_QUERY_KEY,
  useAssistantTools,
} from "../../ai/lib/useAssistantTools.ts";
import { useStaysTrue } from "../../ai/lib/useStaysTrue.ts";
import { DesignView } from "../../core/components/DesignView.tsx";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { SETTINGS_TEXTS, type SettingsText } from "../lib/settingsTexts.ts";

/** The routes of the OrgMe server that forward to the settings of the AI service. */
const AI_SERVICE_API = "/api/ai/service";

/** The owner changes the AI here, so the open assistant panel follows soon. */
const STATE_EVERY_MS = 5_000;

/** Says how to start the service. The button keeps the focus while it checks. */
function NotStarted({
  ai,
  check,
}: {
  ai: AiState;
  check: () => Promise<unknown>;
}) {
  const t = useTexts(SETTINGS_TEXTS);
  const language = useLanguage();
  const [result, setResult] = useState<SettingsText | null>(null);
  async function checkAgain() {
    setResult("checking");
    await check();
    // This notice is gone when the service answered.
    setResult("notReached");
  }
  return (
    <Card>
      <h1>{t("aiTitle")}</h1>
      <p role="status">{noAiText(ai, language)}</p>
      <Btn onClick={() => void checkAgain()}>{t("checkAgain")}</Btn>
      <p role="status">{result && t(result)}</p>
    </Card>
  );
}

/**
 * Einstellungen → KI-Einstellungen: the settings page of the AI service
 * (ADR-0007 decision 9). OrgMe stores nothing of it. While the service does
 * not run, the page says how to start it. Once shown, the page of the service
 * stays, so that nothing the owner typed is lost.
 */
export function AiSettings() {
  const t = useTexts(SETTINGS_TEXTS);
  const language = useLanguage();
  const { data: ai, refetch, isError } = useAiState(STATE_EVERY_MS);
  useAssistantTools(ai?.state === "ready", STATE_EVERY_MS);
  const qc = useQueryClient();
  // The owner may have changed the AI and its tools here: the other views read them again.
  useEffect(
    () => () => {
      void qc.invalidateQueries({ queryKey: AI_STATE_QUERY_KEY });
      void qc.invalidateQueries({ queryKey: AI_TOOLS_QUERY_KEY });
    },
    [qc],
  );
  const notStarted = ai?.state === "not-started";
  const pageShown = useStaysTrue(ai ? !notStarted : isError);

  return (
    <DesignView>
      <div className="settings-page">
        <p>
          <Link to="/settings" className="settings-back">
            ← {t("back")}
          </Link>
        </p>
        {!ai && !isError && <p role="status">{t("loading")}</p>}
        {notStarted && !pageShown && <NotStarted ai={ai} check={refetch} />}
        {(notStarted || ai?.state === "failed") && pageShown && (
          <p role="status">{noAiText(ai, language)}</p>
        )}
        {pageShown && (
          <AiSettingsPage apiBase={AI_SERVICE_API} language={language} />
        )}
      </div>
    </DesignView>
  );
}
