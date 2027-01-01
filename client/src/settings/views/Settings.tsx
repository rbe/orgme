import { useQuery } from "@tanstack/react-query";
import { Card, ErrorState, PageHead } from "@rbe/orgme-ui";
import { Check } from "lucide-react";
import { DesignView } from "../../core/components/DesignView.tsx";
import { api, type AppSettings } from "../../core/lib/api.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { ICloudSettings } from "../../calendar/components/ICloudSettings.tsx";
import { InvoiceSellerSettings } from "../../invoices/components/InvoiceSellerSettings.tsx";
import { AssistantSettings } from "../components/AssistantSettings.tsx";
import { GeneralSettings } from "../components/GeneralSettings.tsx";
import { ReminderSettings } from "../components/ReminderSettings.tsx";
import { McpServers } from "../components/McpServers.tsx";
import { CAPTURE_SYNTAX } from "../lib/captureSyntax.ts";
import { SETTINGS_TEXTS } from "../lib/settingsTexts.ts";
import { useSettingsSave } from "../lib/useSettingsSave.ts";

/** Says that a change is stored, because the page has no save button. */
function SaveState({
  isSaving,
  isSaved,
}: Record<"isSaving" | "isSaved", boolean>) {
  const t = useTexts(SETTINGS_TEXTS);
  return (
    <p className="settings-saved" role="status">
      {isSaving && t("saving")}
      {!isSaving && isSaved && (
        <>
          <Check size={16} aria-hidden="true" />
          {t("saved")}
        </>
      )}
    </p>
  );
}

function CaptureSyntax() {
  const t = useTexts(SETTINGS_TEXTS);
  const language = useLanguage();
  return (
    <Card title={t("syntax")}>
      <dl className="settings-syntax">
        {CAPTURE_SYNTAX[language].map(([syntax, meaning]) => (
          <div key={syntax}>
            <dt>{syntax}</dt>
            <dd>{meaning}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function StoredSettings({ settings }: { settings: AppSettings }) {
  const t = useTexts(SETTINGS_TEXTS);
  const { save, saveSwitch, isSaving, isSaved } = useSettingsSave();
  return (
    <>
      {!settings.meName && <p className="ui-note">{t("welcome")}</p>}
      <GeneralSettings
        meName={settings.meName ?? ""}
        dataDir={settings.dataDir?.trim() ?? ""}
        onSaveName={(meName) => save({ meName })}
      />
      <ReminderSettings />
      <ICloudSettings />
      <AssistantSettings settings={settings} onChange={saveSwitch} />
      <InvoiceSellerSettings />
      <McpServers
        stored={settings.mcpServers}
        onSave={(mcpServers) => save({ mcpServers })}
      />
      <CaptureSyntax />
      <SaveState isSaving={isSaving} isSaved={isSaved} />
    </>
  );
}

export function Settings() {
  const t = useTexts(SETTINGS_TEXTS);
  const { data, isError, refetch } = useQuery({
    queryKey: ["settings"],
    queryFn: api.settings.get,
  });
  return (
    <DesignView>
      <div className="settings-page">
        <PageHead title={t("title")} sub={t("intro")} />
        {data ? (
          <StoredSettings settings={data} />
        ) : isError ? (
          <ErrorState onRetry={() => void refetch()} retryLabel={t("reload")}>
            {t("failed")}
          </ErrorState>
        ) : (
          <p role="status">{t("loading")}</p>
        )}
      </div>
    </DesignView>
  );
}
