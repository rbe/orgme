import type { Language } from "../../core/lib/language.ts";
import {
  readRepeatRule,
  type RepeatUnit,
} from "../../../../shared/src/journal/repeatRule.ts";

/** The rules that a select offers. Any other rule comes from the capture bar. */
export const REPEAT_CHOICES = ["1d", "1w", "2w", "1m", "3m", "6m", "1y"];

const ONE: Record<Language, Record<RepeatUnit, string>> = {
  de: { d: "jeden Tag", w: "jede Woche", m: "jeden Monat", y: "jedes Jahr" },
  en: { d: "every day", w: "every week", m: "every month", y: "every year" },
};

const MANY: Record<Language, Record<RepeatUnit, string>> = {
  de: {
    d: "alle {count} Tage",
    w: "alle {count} Wochen",
    m: "alle {count} Monate",
    y: "alle {count} Jahre",
  },
  en: {
    d: "every {count} days",
    w: "every {count} weeks",
    m: "every {count} months",
    y: "every {count} years",
  },
};

export const NO_REPEAT: Record<Language, string> = {
  de: "Einmalig",
  en: "Once",
};

/** A rule in words: `1m` is "jeden Monat", `2w` is "alle 2 Wochen". */
export function repeatText(rule: string, language: Language): string {
  const parsed = readRepeatRule(rule);
  if (!parsed) return rule;
  const { count, unit } = parsed;
  if (count === 1) return ONE[language][unit];
  return MANY[language][unit].replace("{count}", String(count));
}
