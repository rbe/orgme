import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import {
  Btn,
  leaveWhenStored,
  useAutosave,
  type Autosave,
} from "@rbe/orgme-ui";
import { localDateKey } from "../../../../shared/src/kernel/dateKey.ts";
import { invoiceTotals } from "../../../../shared/src/invoices/invoiceTotals.ts";
import type {
  InvoiceBuyer,
  InvoiceDraft,
  InvoiceJson,
  InvoiceSeller,
  InvoiceTotals,
} from "../../../../shared/src/invoices/invoiceTypes.ts";
import { CloseButtons, SaveLine } from "../../core/components/SaveLine.tsx";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { useStoreWrite } from "../../core/lib/useStoreWrite.ts";
import { isWholeDate } from "../../core/lib/wholeDate.ts";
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

/** What an invoice does not need of its buyer. */
const BUYER_OPTIONAL: readonly (keyof InvoiceBuyer)[] = [
  "contactName",
  "email",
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

/** The fields of the form, and the draft that they make. */
function useInvoiceFields(sellers: InvoiceSeller[], editing?: InvoiceJson) {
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

  const seller = sellers.find((s) => s.tenant === tenant);
  const totals = lines.every(isComplete)
    ? invoiceTotals(lines, seller?.smallBusiness ?? false)
    : null;
  const firstMissing = () => {
    if (!seller) return t("missingSeller", { tenant });
    const date = DATE_FIELDS.find(([key]) => !isWholeDate(dates[key]));
    if (date) return t("missingDate", { field: t(date[1]) });
    if (dates.deliveryPeriodStart > dates.deliveryPeriodEnd)
      return t("endBeforeStart");
    if (buyer.name.trim() === "") return t("missingBuyer");
    const field = BUYER_FIELDS.find(
      ([key]) => !BUYER_OPTIONAL.includes(key) && buyer[key].trim() === "",
    );
    if (field) return t("missingBuyerField", { field: t(field[1]) });
    const number = lines.findIndex((line) => !isComplete(line)) + 1;
    return number > 0 ? t("missingLine", { number }) : null;
  };
  const draft: InvoiceDraft = {
    tenant,
    range: Number(range),
    ...dates,
    currency: "EUR",
    buyer,
    lines,
  };
  return {
    ...{ tenant, setTenant, range, setRange, dates, setDates },
    ...{ buyer, setBuyer, inputs, setInputs, totals, draft },
    missing: firstMissing(),
  };
}

interface InvoiceFieldsProps {
  fields: ReturnType<typeof useInvoiceFields>;
  sellers: InvoiceSeller[];
  /** The buyers of earlier invoices, offered by name. */
  buyers: InvoiceBuyer[];
  /** The tenant and the number range of a given number stay. */
  isNumbered: boolean;
}

function InvoiceFields({
  fields,
  sellers,
  buyers,
  isNumbered,
}: InvoiceFieldsProps) {
  const t = useTexts(INVOICE_TEXTS);
  const { dates, totals } = fields;
  return (
    <>
      <div className="design-view-fields">
        <label className="design-view-field">
          {t("tenant")}
          <select
            value={fields.tenant}
            disabled={isNumbered}
            onChange={(e) => fields.setTenant(Number(e.target.value))}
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
            value={fields.range}
            disabled={isNumbered}
            onChange={(e) => fields.setRange(e.target.value)}
          />
        </label>
        {DATE_FIELDS.map(([key, label]) => (
          <label key={key} className="design-view-field">
            {t(label)}
            <input
              type="date"
              value={dates[key]}
              onChange={(e) =>
                fields.setDates({ ...dates, [key]: e.target.value })
              }
            />
          </label>
        ))}
      </div>

      <h3 className="ui-section-title">{t("buyer")}</h3>
      <BuyerFields
        buyer={fields.buyer}
        earlier={buyers}
        onChange={fields.setBuyer}
      />

      <h3 className="ui-section-title">{t("lines")}</h3>
      <InvoiceLines lines={fields.inputs} onChange={fields.setInputs} />

      {totals && <Totals {...totals} />}
    </>
  );
}

/** The heading of the form, which gets the focus when the form opens. */
function FormHeading({ children }: { children: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <h2 ref={heading} tabIndex={-1}>
      {children}
    </h2>
  );
}

interface FormProps {
  /** One or more senders. */
  sellers: InvoiceSeller[];
  /** The buyers of earlier invoices, offered by name. */
  buyers: InvoiceBuyer[];
  busy: boolean;
  onClose: () => void;
}

export interface NewInvoiceFormProps extends FormProps {
  onCreate: (draft: InvoiceDraft) => void;
}

/** The form of a new invoice (ADR-2026-12-19-pr2 decisions 1, 5, and 6). */
export function NewInvoiceForm({
  sellers,
  buyers,
  busy,
  onCreate,
  onClose,
}: NewInvoiceFormProps) {
  const t = useTexts(INVOICE_TEXTS);
  const fields = useInvoiceFields(sellers);
  const { missing, draft } = fields;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!missing) onCreate(draft);
  }

  return (
    <form
      className="ui-card invoices-form"
      onSubmit={submit}
      aria-label={t("form")}
    >
      <FormHeading>{t("newInvoice")}</FormHeading>
      <InvoiceFields
        fields={fields}
        sellers={sellers}
        buyers={buyers}
        isNumbered={false}
      />
      <p className="invoices-missing" role="status">
        {missing}
      </p>
      <div className="design-view-actions">
        <Btn type="submit" disabled={missing !== null || busy}>
          {t("create")}
        </Btn>
        <Btn variant="secondary" onClick={onClose}>
          {t("cancel")}
        </Btn>
      </div>
    </form>
  );
}

export interface ChangeInvoiceFormProps extends FormProps {
  /** The invoice JSON of the draft that the owner changes. */
  editing: InvoiceJson;
  /** Lets the page ask whether the form may go. */
  saveRef: RefObject<Autosave | null>;
  /** Stores the draft without a new PDF. */
  onStore: (number: string, draft: InvoiceDraft) => Promise<unknown>;
  /** Makes the PDF of the stored draft. */
  onRender: (number: string) => void;
}

/** The form of a draft. It stores each change at once, and the PDF waits for a click (ADR-2026-12-19-pr2 decision 5). */
export function ChangeInvoiceForm({
  sellers,
  buyers,
  busy,
  editing,
  saveRef,
  onStore,
  onRender,
  onClose,
}: ChangeInvoiceFormProps) {
  const t = useTexts(INVOICE_TEXTS);
  const number = editing.invoiceNumber;
  const fields = useInvoiceFields(sellers, editing);
  const { missing, draft, dates, buyer, inputs } = fields;
  const save = useAutosave(
    missing ? null : draft,
    useStoreWrite((changed: InvoiceDraft) => onStore(number, changed)),
    { typed: { dates, buyer, inputs }, ref: saveRef },
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    void leaveWhenStored(save, () => onRender(number));
  }

  return (
    <form
      className="ui-card invoices-form"
      onSubmit={submit}
      onBlur={save.onBlur}
      aria-label={t("form")}
    >
      <FormHeading>{t("changeInvoice", { number })}</FormHeading>
      <InvoiceFields
        fields={fields}
        sellers={sellers}
        buyers={buyers}
        isNumbered
      />
      <SaveLine
        save={save}
        invalid={t("notStored", { reason: missing ?? "" })}
      />
      <div className="design-view-actions">
        <Btn type="submit" disabled={missing !== null || busy}>
          {t("createPdf")}
        </Btn>
        <CloseButtons save={save} onDone={onClose} />
      </div>
    </form>
  );
}
