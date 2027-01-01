import { Badge, Btn } from "@rbe/orgme-ui";
import type {
  InvoiceJson,
  InvoiceRow,
} from "../../../../shared/src/invoices/invoiceTypes.ts";
import { formatDate } from "../../../../shared/src/journal/journalDates.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { invoiceApi } from "../lib/invoiceApi.ts";
import { formatAmount } from "../lib/formatAmount.ts";
import { INVOICE_TEXTS } from "../lib/invoiceTexts.ts";

export interface InvoiceActions {
  busy: boolean;
  onChange: (invoice: InvoiceJson) => void;
  onRender: (number: string) => void;
  onSent: (number: string) => void;
  onDelete: (number: string) => void;
}

/** What a draft allows: a change, the PDF, the mark as sent, and a delete. */
function DraftActions({
  row,
  busy,
  onChange,
  onRender,
  onSent,
  onDelete,
}: InvoiceActions & { row: InvoiceRow }) {
  const t = useTexts(INVOICE_TEXTS);
  const { number, invoice, hasPdf } = row;
  const look = { variant: "secondary", size: "sm", disabled: busy } as const;
  return (
    <>
      {invoice && (
        <Btn {...look} onClick={() => onChange(invoice)}>
          {t("change")}
        </Btn>
      )}
      {invoice && !hasPdf && (
        <Btn {...look} onClick={() => onRender(number)}>
          {t("createPdf")}
        </Btn>
      )}
      {hasPdf && (
        <Btn
          {...look}
          onClick={() => {
            if (confirm(t("confirmSent", { number }))) onSent(number);
          }}
        >
          {t("markSent")}
        </Btn>
      )}
      <Btn
        {...look}
        variant="ghost"
        className="invoices-delete"
        onClick={() => {
          if (confirm(t("confirmDelete", { number }))) onDelete(number);
        }}
      >
        {t("delete")}
      </Btn>
    </>
  );
}

function Row({ row, ...actions }: InvoiceActions & { row: InvoiceRow }) {
  const t = useTexts(INVOICE_TEXTS);
  const language = useLanguage();
  const { number, invoice } = row;
  const isDraft = row.state === "draft";
  return (
    <tr>
      <td className="invoices-number">{number}</td>
      <td>{invoice?.buyer.name ?? t("fileMissing")}</td>
      <td className="invoices-date">
        {invoice && formatDate(invoice.issueDate, language)}
      </td>
      <td className="invoices-amount">
        {invoice && formatAmount(invoice.totals.gross, language)}
      </td>
      <td>
        <Badge tone={isDraft ? "warn" : "ok"}>
          {t(isDraft ? "draft" : "sent")}
        </Badge>
      </td>
      <td>
        <div className="design-view-actions">
          {row.hasPdf && (
            <a
              className="ui-btn ui-btn--secondary ui-btn--sm"
              href={invoiceApi.pdfUrl(number)}
              target="_blank"
              rel="noreferrer"
            >
              {t("openPdf")}
            </a>
          )}
          {isDraft && <DraftActions row={row} {...actions} />}
        </div>
      </td>
    </tr>
  );
}

export function InvoiceTable({
  rows,
  ...actions
}: InvoiceActions & { rows: InvoiceRow[] }) {
  const t = useTexts(INVOICE_TEXTS);
  return (
    <div className="ui-card ui-scroll">
      <table className="invoices-table">
        <thead>
          <tr>
            <th>{t("number")}</th>
            <th>{t("buyer")}</th>
            <th>{t("date")}</th>
            <th className="invoices-amount">{t("gross")}</th>
            <th>{t("state")}</th>
            <th>{t("actions")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Row key={row.number} row={row} {...actions} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
