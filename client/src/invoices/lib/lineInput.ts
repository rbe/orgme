import type { Language } from "../../core/lib/language.ts";
import type { InvoiceLine } from "../../../../shared/src/invoices/invoiceTypes.ts";

/** One line as the inputs hold it: texts, so a half-typed number stays visible. */
export interface LineInput {
  quantity: string;
  name: string;
  description: string;
  unitPrice: string;
  vatPercent: string;
}

export const EMPTY_LINE: LineInput = {
  quantity: "1",
  name: "",
  description: "",
  unitPrice: "",
  vatPercent: "19",
};

/** Thousands with their mark, such as `1,234`: three digits after each mark. */
const GROUPED = {
  de: /^-?[1-9]\d{0,2}(\.\d{3})+$/,
  en: /^-?[1-9]\d{0,2}(,\d{3})+$/,
};

/**
 * A decimal text as a number, or NaN. With a point and a comma, the last of
 * the two starts the decimals: `1.234,50` and `1,234.50`. With one of them,
 * the language says what `1,234` and `1.234` mean, and `1,5` and `1.5` are
 * decimals in both.
 */
export function decimal(text: string, language: Language): number {
  const trimmed = text.trim();
  if (trimmed === "") return Number.NaN;
  if (GROUPED[language].test(trimmed))
    return Number(trimmed.replace(/[.,]/g, ""));
  const decimals = Math.max(trimmed.lastIndexOf(","), trimmed.lastIndexOf("."));
  if (decimals < 0) return Number(trimmed);
  const mark = trimmed[decimals];
  const other = mark === "," ? "." : ",";
  // A second decimal mark stays and makes the text no number.
  return Number(trimmed.replaceAll(other, "").replace(mark, "."));
}

const decimalText = (value: number, language: Language) =>
  language === "de" ? String(value).replace(".", ",") : String(value);

export function lineInputOf(line: InvoiceLine, language: Language): LineInput {
  return {
    quantity: decimalText(line.quantity, language),
    name: line.name,
    description: line.description,
    unitPrice: decimalText(line.unitPrice, language),
    vatPercent: decimalText(line.vatPercent, language),
  };
}

export function lineOf(input: LineInput, language: Language): InvoiceLine {
  return {
    quantity: decimal(input.quantity, language),
    name: input.name,
    description: input.description,
    unitPrice: decimal(input.unitPrice, language),
    vatPercent: decimal(input.vatPercent, language),
  };
}

/** The same line in the number format of another language. A half-typed number stays. */
export function inLanguage(
  input: LineInput,
  from: Language,
  to: Language,
): LineInput {
  const convert = (text: string) => {
    const value = decimal(text, from);
    return Number.isNaN(value) ? text : decimalText(value, to);
  };
  return {
    ...input,
    quantity: convert(input.quantity),
    unitPrice: convert(input.unitPrice),
    vatPercent: convert(input.vatPercent),
  };
}

export function isComplete(line: InvoiceLine): boolean {
  return (
    line.quantity > 0 &&
    line.name.trim() !== "" &&
    line.unitPrice >= 0 &&
    line.vatPercent >= 0 &&
    line.vatPercent <= 100
  );
}
