import { Repeat } from "lucide-react";
import { plainRepeatRule } from "../../../../shared/src/journal/repeatRule.ts";
import { useLanguage } from "../../core/lib/language.ts";
import { NO_REPEAT, REPEAT_CHOICES, repeatText } from "../lib/repeatTexts.ts";

/** The choices of a repetition, with `rule` even when it is not a usual one. */
export function RepeatOptions({ rule }: { rule: string }) {
  const language = useLanguage();
  const choices =
    !rule || REPEAT_CHOICES.includes(rule)
      ? REPEAT_CHOICES
      : [rule, ...REPEAT_CHOICES];
  return (
    <>
      <option value="">{NO_REPEAT[language]}</option>
      {choices.map((choice) => (
        <option key={choice} value={choice}>
          {repeatText(choice, language)}
        </option>
      ))}
    </>
  );
}

/** The repetition of a task on its card. */
export function RepeatSelect({
  label,
  rule,
  onChange,
}: {
  label: string;
  rule: string | null;
  onChange: (rule: string) => void;
}) {
  const plainRule = rule ? plainRepeatRule(rule) : "";
  return (
    <label className={`ec-repeat ${rule ? "ec-chip" : "ec-chip-add"}`}>
      <Repeat size={11} aria-hidden="true" />
      <select
        aria-label={label}
        value={plainRule}
        onChange={(e) => onChange(e.target.value)}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <RepeatOptions rule={plainRule} />
      </select>
    </label>
  );
}
