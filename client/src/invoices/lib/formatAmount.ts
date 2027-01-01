import type { Language } from "../../core/lib/language.ts";

/** An amount with two decimals: `1.234,50` in German, `1,234.50` in English. */
export function formatAmount(value: number, language: Language): string {
  return value.toLocaleString(language === "en" ? "en-GB" : "de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
