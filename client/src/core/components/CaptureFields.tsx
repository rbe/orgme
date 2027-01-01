import { CAPTURE_TEXTS } from "../lib/captureTexts.ts";
import { useTexts } from "../lib/language.ts";

/** How urgent or how complex an entry is. Empty is not set. */
export type Level = "high" | "medium" | "low" | "";

export function LevelField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Level;
  onChange: (level: Level) => void;
}) {
  const t = useTexts(CAPTURE_TEXTS);
  return (
    <label className="design-view-field">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as Level)}>
        <option value="">—</option>
        <option value="high">{t("high")}</option>
        <option value="medium">{t("medium")}</option>
        <option value="low">{t("low")}</option>
      </select>
    </label>
  );
}

export function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (date: string) => void;
}) {
  return (
    <label className="design-view-field">
      {label}
      <input
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/** The markers that the capture bar understands. */
export function MarkerHint() {
  const t = useTexts(CAPTURE_TEXTS);
  return (
    <ul className="cbar-hint cbar-markers">
      <li>{t("person")}</li>
      <li>{t("topic")}</li>
      <li>!{t("deadline")}</li>
      <li>~{t("followUp")}</li>
      <li title={t("repeatHint")}>!{t("repeatMarker")}</li>
      <li>^{t("priority")}</li>
      <li>%{t("complexity")}</li>
      <li>%(cx,pr)</li>
      <li title={t("taskHint")}>{t("task")}</li>
      <li title={t("eventHint")}>{t("event")}</li>
      <li title={t("askHint")}>{t("ask")}</li>
    </ul>
  );
}
