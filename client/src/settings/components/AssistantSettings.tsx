import { Link } from "react-router-dom";
import { Card } from "@rbe/orgme-ui";
import { ModelChoice } from "../../ai/components/ModelChoice.tsx";
import { aiReceiver, noAiText } from "../../ai/lib/aiReceiver.ts";
import { useAiState } from "../../ai/lib/useAiState.ts";
import type { AppSettings } from "../../core/lib/api.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { SETTINGS_TEXTS } from "../lib/settingsTexts.ts";
import type { SwitchChange } from "../lib/useSettingsSave.ts";
import { SettingSwitch } from "./SettingSwitch.tsx";
import { SubsystemToolSettings } from "./SubsystemToolSettings.tsx";

/** What the assistant may do, and which AI it asks. The AI itself is set in KI-Einstellungen. */
export function AssistantSettings({
  settings,
  onChange,
}: {
  settings: AppSettings;
  onChange: (change: SwitchChange) => void;
}) {
  const t = useTexts(SETTINGS_TEXTS);
  const language = useLanguage();
  const { data: ai } = useAiState();
  const receiver = ai?.state === "ready" ? ai : null;

  return (
    <Card title={t("ai")}>
      {ai && (
        <p className="settings-hint">
          {noAiText(ai, language) ??
            t("asks", {
              receiver: aiReceiver(ai, language),
              model: ai.model ?? "",
            })}
        </p>
      )}
      <p>
        <Link
          to="/settings/ai"
          className="ui-btn ui-btn--secondary settings-link"
        >
          {t("openAi")}
        </Link>
      </p>
      <p className="settings-hint">{t("aiToolsHint")}</p>
      {receiver && (
        <>
          <ModelChoice ai={receiver} />
          <SettingSwitch
            title={t("thinking")}
            on={settings.aiThinking ?? false}
            onChange={(aiThinking) => onChange({ aiThinking })}
          >
            {t("thinkingHint")}
          </SettingSwitch>
          <SettingSwitch
            title={t("classify")}
            on={settings.aiCaptureClassify ?? false}
            onChange={(aiCaptureClassify) => onChange({ aiCaptureClassify })}
          >
            {t("classifyHint", { receiver: aiReceiver(receiver, language) })}
          </SettingSwitch>
        </>
      )}
      <SubsystemToolSettings
        value={settings.aiSubsystemTools ?? {}}
        onChange={(aiSubsystemTools) => onChange({ aiSubsystemTools })}
        receiver={receiver}
      />
    </Card>
  );
}
