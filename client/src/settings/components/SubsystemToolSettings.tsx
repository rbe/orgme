import { aiReceiver } from "../../ai/lib/aiReceiver.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { useSubsystems } from "../../subsystems/lib/useSubsystems.ts";
import { SETTINGS_TEXTS } from "../lib/settingsTexts.ts";
import { SettingSwitch } from "./SettingSwitch.tsx";

type Receiver = Parameters<typeof aiReceiver>[0];

interface Props {
  /** Per subsystem name whether its tools are on. A missing name is off. */
  value: Record<string, boolean>;
  onChange: (next: Record<string, boolean>) => void;
  /** The AI of the assistant, or null without one. `/mcp` uses the tools also then. */
  receiver: Receiver | null;
}

/**
 * One switch „Werkzeuge von {name}“ for each subsystem that has tools: whether
 * the assistant and `/mcp` may read and change it. A switch that is on
 * always shows, so that the owner can turn it off.
 */
export function SubsystemToolSettings({ value, onChange, receiver }: Props) {
  const t = useTexts(SETTINGS_TEXTS);
  const language = useLanguage();
  const { data } = useSubsystems();
  const subsystems = (data?.subsystems ?? []).filter(
    ({ name, tools }) => tools || value[name] === true,
  );
  return subsystems.map(({ name }) => (
    <SettingSwitch
      key={name}
      title={t("tools", { name })}
      on={value[name] === true}
      onChange={(on) => onChange({ ...value, [name]: on })}
    >
      {t("toolsHint", {
        name,
        receiver: receiver ? aiReceiver(receiver, language) : t("anyAi"),
      })}
    </SettingSwitch>
  ));
}
