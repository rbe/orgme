import { useEffect, useRef, useState, type FormEvent } from "react";
import { Btn } from "@rbe/orgme-ui";
import { localDateKey } from "../../../../shared/src/kernel/dateKey.ts";
import { invoiceTotals } from "../../../../shared/src/invoices/invoiceTotals.ts";
import type {
  InvoiceBuyer,
  InvoiceDraft,
  InvoiceJson,
  InvoiceSeller,
  InvoiceTotals,
} from "../../../../shared/src/invoices/invoiceTypes.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { formatAmount } from "../lib/formatAmount.ts";
import { INVOICE_TEXTS, type InvoiceText } from "../lib/invoiceTexts.ts";
import {
  EMPTY_LINE,
  inLanguage,
  isComplete,
  lineInputOf,
  lineOf,
} from "../lib/lineInput.ts";
import { InvoiceLines } from "./InvoiceLines.tsx";

const EMPTY_BUYER: InvoiceBuyer = {
  id: "",
  name: "",
  address: "",
  zip: "",
  city: "",
  country: "DE",
  contactName: "",
  email: "",
};

const BUYER_FIELDS: readonly [keyof InvoiceBuyer, InvoiceText][] = [
  ["id", "buyerId"],
  ["name", "name"],
  ["address", "address"],
  ["zip", "zip"],
  ["city", "city"],
  ["country", "country"],
  ["contactName", "contact"],
  ["email", "email"],
];

type DateField =
  | "issueDate"
  | "dueDate"
  | "deliveryPeriodStart"
  | "deliveryPeriodEnd";

const DATE_FIELDS: readonly [DateField, InvoiceText][] = [
  ["issueDate", "issueDate"],
  ["dueDate", "dueDate"],
  ["deliveryPeriodStart", "start"],
  ["deliveryPeriodEnd", "end"],
];

function startDates(editing?: InvoiceJson): Record<DateField, string> {
  const today = localDateKey();
  return {
    issueDate: editing?.issueDate ?? today,
    dueDate: editing?.dueDate ?? today,
    deliveryPeriodStart: editing?.deliveryPeriodStart ?? today,
    deliveryPeriodEnd: editing?.deliveryPeriodEnd ?? today,
  };
}

function BuyerFields({
  buyer,
  earlier,
  onChange,
}: {
  buyer: InvoiceBuyer;
  earlier: InvoiceBuyer[];
  onChange: (buyer: InvoiceBuyer) => void;
}) {
  const t = useTexts(INVOICE_TEXTS);

  /** The name of an earlier buyer fills the other fields. */
  function typeField(key: keyof InvoiceBuyer, value: string) {
    const known = key === "name" && earlier.find((b) => b.name === value);
    onChange(known ? { ...known } : { ...buyer, [key]: value });
  }

  return (
    <>
      <datalist id="invoices-buyers">
        {earlier.map((b) => (
          <option key={`${b.id}-${b.name}`} value={b.name} />
        ))}
      </datalist>
      <div className="design-view-fields">
        {BUYER_FIELDS.map(([key, label]) => (
          <label key={key} className="design-view-field">
            {t(label)}
            <input
              value={buyer[key]}
              list={key === "name" ? "invoices-buyers" : undefined}
              onChange={(e) => typeField(key, e.target.value)}
            />
          </label>
        ))}
      </div>
    </>
  );
}

function Totals({ net, tax, gross }: InvoiceTotals) {
  const t = useTexts(INVOICE_TEXTS);
  const language = useLanguage();
  return (
    <div className="invoices-totals" role="group" aria-label={t("totals")}>
      <span>
        {t("net")} {formatAmount(net, language)}
      </span>
      <span>
        {t("tax")} {formatAmount(tax, language)}
      </span>
      <strong>
        {t("gross")} {formatAmount(gross, language)}
      </strong>
    </div>
  );
}

/** The input lines, whose numbers follow the language of the page. */
function useLineInputs(editing?: InvoiceJson) {
  const language = useLanguage();
  const [writtenIn, setWrittenIn] = useState(language);
  const [inputs, setInputs] = useState(() =>
    editing
      ? editing.lines.map((line) => lineInputOf(line, language))
      : [EMPTY_LINE],
  );
  // `1,234` means another number after a change of the language.
  if (writtenIn !== language) {
    setWrittenIn(language);
    setInputs(inputs.map((line) => inLanguage(line, writtenIn, language)));
  }
  const lines = inputs.map((input) => lineOf(input, writtenIn));
  return { inputs, setInputs, lines };
}

export interface InvoiceFormProps {
  /** One or more senders. */
  sellers: InvoiceSeller[];
  /** The buyers of earlier invoices, offered by name. */
  buyers: InvoiceBuyer[];
  /** The invoice JSON of a draft that the owner changes; absent for a new invoice. */
  editing?: InvoiceJson;
  busy: boolean;
  onSubmit: (draft: InvoiceDraft) => void;
  onCancel: () => void;
}

/** The form of a new or a changed invoice (ADR-2026-12-19-pr2 decisions 1, 5, and 6). */
export function InvoiceForm({
  sellers,
  buyers,
  editing,
  busy,
  onSubmit,
  onCancel,
}: InvoiceFormProps) {
  const t = useTexts(INVOICE_TEXTS);
  // The number of an invoice holds its tenant and its number range.
  const [tenant, setTenant] = useState(
    editing ? Number(editing.invoiceNumber[0]) : sellers[0].tenant,
  );
  const [range, setRange] = useState(
    editing ? editing.invoiceNumber.slice(1, 3) : "01",
  );
  const [dates, setDates] = useState(() => startDates(editing));
  const [buyer, setBuyer] = useState(editing?.buyer ?? EMPTY_BUYER);
  const { inputs, setInputs, lines } = useLineInputs(editing);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const seller = sellers.find((s) => s.tenant === tenant);
  const totals = lines.every(isComplete)
    ? invoiceTotals(lines, seller?.smallBusiness ?? false)
    : null;
  const firstMissing = () => {
    if (!seller) return t("missingSeller", { tenant });
    if (buyer.name.trim() === "") return t("missingBuyer");
    const number = lines.findIndex((line) => !isComplete(line)) + 1;
    return number > 0 ? t("missingLine", { number }) : null;
  };
  const missing = firstMissing();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (missing) return;
    onSubmit({
      tenant,
      range: Number(range),
      ...dates,
      currency: "EUR",
      buyer,
      lines,
    });
  }

  return (
    <form
      className="ui-card invoices-form"
      onSubmit={submit}
      aria-label={t("form")}
    >
      <h2 ref={heading} tabIndex={-1}>
        {editing
          ? t("changeInvoice", { number: editing.invoiceNumber })
          : t("newInvoice")}
      </h2>
      <div className="design-view-fields">
        <label className="design-view-field">
          {t("tenant")}
          <select
            value={tenant}
            disabled={editing !== undefined}
            onChange={(e) => setTenant(Number(e.target.value))}
          >
            {sellers.map((s) => (
              <option key={s.tenant} value={s.tenant}>
                {s.tenant} – {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="design-view-field">
          {t("range")}
          <input
            inputMode="numeric"
            pattern="[0-9]{1,2}"
            value={range}
            disabled={editing !== undefined}
            onChange={(e) => setRange(e.target.value)}
          />
        </label>
        {DATE_FIELDS.map(([key, label]) => (
          <label key={key} className="design-view-field">
            {t(label)}
            <input
              type="date"
              value={dates[key]}
              onChange={(e) => setDates({ ...dates, [key]: e.target.value })}
            />
          </label>
        ))}
      </div>

      <h3 className="ui-section-title">{t("buyer")}</h3>
      <BuyerFields buyer={buyer} earlier={buyers} onChange={setBuyer} />

      <h3 className="ui-section-title">{t("lines")}</h3>
      <InvoiceLines lines={inputs} onChange={setInputs} />

      {totals && <Totals {...totals} />}

      <p className="invoices-missing" role="status">
        {missing}
      </p>
      <div className="design-view-actions">
        <Btn type="submit" disabled={missing !== null || busy}>
          {t(editing ? "saveAndCreate" : "create")}
        </Btn>
        <Btn variant="secondary" onClick={onCancel}>
          {t("cancel")}
        </Btn>
      </div>
    </form>
  );
}
