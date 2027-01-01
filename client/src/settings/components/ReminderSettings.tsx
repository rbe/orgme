import { useState } from "react";
import { Card } from "@rbe/orgme-ui";
import { useTexts } from "../../core/lib/language.ts";
import {
  turnRemindersOff,
  turnRemindersOn,
  type ReminderProblem,
  useRemindersOn,
} from "../../calendar/lib/reminderChoice.ts";
import { REMINDER_TEXTS } from "../../calendar/lib/reminderTexts.ts";
import { SettingSwitch } from "./SettingSwitch.tsx";

/** The message of the day. The choice holds for this browser, not for OrgMe. */
export function ReminderSettings() {
  const t = useTexts(REMINDER_TEXTS);
  const on = useRemindersOn();
  const [result, setResult] = useState<ReminderProblem | "shown" | null>(null);

  async function change(next: boolean) {
    setResult(null);
    if (next) setResult((await turnRemindersOn(t("first"))) ?? "shown");
    else turnRemindersOff();
  }

  return (
    <Card title={t("reminders")}>
      <SettingSwitch
        title={t("daily")}
        on={on}
        onChange={(next) => void change(next)}
      >
        {t("dailyHint")}
      </SettingSwitch>
      <p className="settings-hint" role="status">
        {result && t(result)}
      </p>
    </Card>
  );
}
