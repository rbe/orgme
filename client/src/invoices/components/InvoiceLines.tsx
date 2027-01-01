import { Btn } from "@rbe/orgme-ui";
import { invoiceTotals } from "../../../../shared/src/invoices/invoiceTotals.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { formatAmount } from "../lib/formatAmount.ts";
import { INVOICE_TEXTS, type InvoiceText } from "../lib/invoiceTexts.ts";
import {
  EMPTY_LINE,
  isComplete,
  lineOf,
  type LineInput,
} from "../lib/lineInput.ts";

const FIELDS: readonly [keyof LineInput, InvoiceText, "decimal" | "text"][] = [
  ["quantity", "quantity", "decimal"],
  ["name", "lineName", "text"],
  ["description", "description", "text"],
  ["unitPrice", "unitPrice", "decimal"],
  ["vatPercent", "vat", "decimal"],
];

function LineRow({
  line,
  number,
  onChange,
  onRemove,
}: {
  line: LineInput;
  number: number;
  onChange: (line: LineInput) => void;
  /** Null for the only line, which stays. */
  onRemove: (() => void) | null;
}) {
  const t = useTexts(INVOICE_TEXTS);
  const language = useLanguage();
  const parsed = lineOf(line, language);
  return (
    <div
      className="invoices-line"
      role="group"
      aria-label={t("line", { number })}
    >
      {FIELDS.map(([key, label, inputMode]) => (
        <label key={key} className="design-view-field">
          {t(label)}
          <input
            inputMode={inputMode}
            value={line[key]}
            onChange={(e) => onChange({ ...line, [key]: e.target.value })}
          />
        </label>
      ))}
      <span className="invoices-amount">
        {isComplete(parsed) &&
          formatAmount(invoiceTotals([parsed], true).net, language)}
      </span>
      <Btn
        variant="ghost"
        size="sm"
        disabled={onRemove === null}
        onClick={() => onRemove?.()}
      >
        {t("remove")}
      </Btn>
    </div>
  );
}

/** The lines of an invoice. It has one line or more. */
export function InvoiceLines({
  lines,
  onChange,
}: {
  lines: LineInput[];
  onChange: (lines: LineInput[]) => void;
}) {
  const t = useTexts(INVOICE_TEXTS);
  return (
    <>
      {lines.map((line, index) => (
        <LineRow
          key={index}
          line={line}
          number={index + 1}
          onChange={(next) =>
            onChange(lines.map((l, i) => (i === index ? next : l)))
          }
          onRemove={
            lines.length === 1
              ? null
              : () => onChange(lines.filter((_line, i) => i !== index))
          }
        />
      ))}
      <div>
        <Btn
          variant="secondary"
          size="sm"
          onClick={() => onChange([...lines, EMPTY_LINE])}
        >
          {t("addLine")}
        </Btn>
      </div>
    </>
  );
}
