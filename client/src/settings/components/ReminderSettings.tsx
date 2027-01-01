import { useState } from "react";
import { Card } from "@rbe/orgme-ui";
import { useTexts } from "../../core/lib/language.ts";
import {
  turnRemindersOff,
  turnRemindersOn,
  useRemindersOn,
} from "../../calendar/lib/reminderChoice.ts";
import { REMINDER_TEXTS } from "../../calendar/lib/reminderTexts.ts";
import { SettingSwitch } from "./SettingSwitch.tsx";

/** The message of the day. The choice holds for this browser, not for OrgMe. */
export function ReminderSettings() {
  const t = useTexts(REMINDER_TEXTS);
  const on = useRemindersOn();
  const [refused, setRefused] = useState(false);

  async function change(next: boolean) {
    setRefused(false);
    if (next) setRefused(!(await turnRemindersOn()));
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
        {refused && t("refused")}
      </p>
    </Card>
  );
}
