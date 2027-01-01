/**
 * The checked invoice form, and the invoice JSON that OrgMe writes from it
 * (ADR-2026-12-19-pr2 decision 4). The required fields are those that
 * rbe/erechnung reads (`InvoiceJson`).
 */

import { isDateKey } from "../../../shared/src/kernel/dateKey.ts";
import { invoiceTotals } from "../../../shared/src/invoices/invoiceTotals.ts";
import type {
  InvoiceBuyer,
  InvoiceDraft,
  InvoiceJson,
  InvoiceLine,
  InvoiceSeller,
} from "../../../shared/src/invoices/invoiceTypes.ts";
import { isTenant } from "./invoiceSellers.ts";

/** The most lines of one invoice. */
export const MAX_INVOICE_LINES = 200;

const BUYER_REQUIRED = [
  "id",
  "name",
  "address",
  "zip",
  "city",
  "country",
] as const;
const BUYER_OPTIONAL = ["contactName", "email"] as const;
const DATES = [
  "issueDate",
  "deliveryPeriodStart",
  "deliveryPeriodEnd",
  "dueDate",
] as const;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function buyerOf(value: unknown): InvoiceBuyer | string {
  const b = (value ?? {}) as Record<string, unknown>;
  const buyer: Record<string, string> = {};
  for (const key of BUYER_REQUIRED) {
    buyer[key] = text(b[key]);
    if (buyer[key] === "") return `Das Feld ${key} des Empfängers fehlt`;
  }
  for (const key of BUYER_OPTIONAL) buyer[key] = text(b[key]);
  return buyer as unknown as InvoiceBuyer;
}

function isAmount(value: unknown, min: number): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value < 1e9
  );
}

function lineOf(value: unknown, index: number): InvoiceLine | string {
  const l = (value ?? {}) as Record<string, unknown>;
  const where = `Position ${index + 1}`;
  if (!isAmount(l.quantity, 0) || l.quantity === 0)
    return `${where}: die Menge muss größer als 0 sein`;
  if (text(l.name) === "") return `${where}: die Bezeichnung fehlt`;
  if (!isAmount(l.unitPrice, 0))
    return `${where}: der Einzelpreis darf nicht negativ sein`;
  if (!isAmount(l.vatPercent, 0) || l.vatPercent > 100)
    return `${where}: der Steuersatz muss zwischen 0 und 100 liegen`;
  return {
    quantity: l.quantity,
    name: text(l.name),
    description: text(l.description),
    unitPrice: l.unitPrice,
    vatPercent: l.vatPercent,
  };
}

/** The checked form from a request body, or a German text for `400`. */
export function invoiceDraftOf(body: unknown): InvoiceDraft | string {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!isTenant(b.tenant))
    return "Der Mandant muss eine Ziffer von 1 bis 9 sein";
  if (
    !Number.isInteger(b.range) ||
    (b.range as number) < 0 ||
    (b.range as number) > 99
  )
    return "Der Nummernkreis muss eine Zahl von 0 bis 99 sein";
  for (const key of DATES) {
    if (!isDateKey(b[key]))
      return `Das Datum ${key} muss die Form JJJJ-MM-TT haben`;
  }
  if ((b.deliveryPeriodStart as string) > (b.deliveryPeriodEnd as string))
    return "Der Leistungszeitraum endet vor seinem Beginn";
  const currency = text(b.currency) || "EUR";
  if (!/^[A-Z]{3}$/.test(currency))
    return "Die Währung muss ein Code wie EUR sein";
  const buyer = buyerOf(b.buyer);
  if (typeof buyer === "string") return buyer;
  if (
    !Array.isArray(b.lines) ||
    b.lines.length === 0 ||
    b.lines.length > MAX_INVOICE_LINES
  )
    return `Die Rechnung braucht 1 bis ${MAX_INVOICE_LINES} Positionen`;
  const lines: InvoiceLine[] = [];
  for (const [index, value] of b.lines.entries()) {
    const line = lineOf(value, index);
    if (typeof line === "string") return line;
    lines.push(line);
  }
  return {
    tenant: b.tenant,
    range: b.range as number,
    issueDate: b.issueDate as string,
    deliveryPeriodStart: b.deliveryPeriodStart as string,
    deliveryPeriodEnd: b.deliveryPeriodEnd as string,
    dueDate: b.dueDate as string,
    currency,
    buyer,
    lines,
  };
}

/** The invoice JSON of `number` from the form and the seller of its tenant. */
export function invoiceJsonOf(
  number: string,
  draft: InvoiceDraft,
  seller: InvoiceSeller,
): InvoiceJson {
  const { tenant: _tenant, template: _template, ...sellerFields } = seller;
  return {
    invoiceNumber: number,
    issueDate: draft.issueDate,
    deliveryPeriodStart: draft.deliveryPeriodStart,
    deliveryPeriodEnd: draft.deliveryPeriodEnd,
    dueDate: draft.dueDate,
    currency: draft.currency,
    seller: sellerFields,
    buyer: draft.buyer,
    lines: draft.lines,
    totals: invoiceTotals(draft.lines, seller.smallBusiness),
  };
}

/** The tenant and the range of `number` (`MNNZZZZ`). */
export function rangeOfNumber(number: string): {
  tenant: number;
  range: number;
} {
  return { tenant: Number(number[0]), range: Number(number.slice(1, 3)) };
}

/** True when `number` has the form `MNNZZZZ` of rbe/erechnung (ADR-0011 rule 1). */
export function isInvoiceNumber(number: string): boolean {
  return /^[1-9][0-9]{2}[0-9]{4,18}$/.test(number);
}
