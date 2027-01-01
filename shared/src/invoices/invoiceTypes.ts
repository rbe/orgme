/**
 * Invoices of OrgMe (ADR-2026-12-19-pr2). The field names are those of the
 * invoice JSON of rbe/erechnung (its `TemplateFields`), so the same names
 * reach the odisee26 template.
 */

/** The seller of one tenant digit, kept in the setting `invoiceSellers` (decision 1). */
export interface InvoiceSeller {
  tenant: number;
  name: string;
  address: string;
  zip: string;
  city: string;
  country: string;
  contact: string;
  taxId: string;
  vatId: string;
  iban: string;
  bic: string;
  smallBusiness: boolean;
  /** Name of the odisee26 template of this seller. */
  template: string;
}

export interface InvoiceSellerList {
  sellers: InvoiceSeller[];
}

export interface InvoiceBuyer {
  id: string;
  name: string;
  address: string;
  zip: string;
  city: string;
  country: string;
  contactName: string;
  email: string;
}

export interface InvoiceLine {
  quantity: number;
  name: string;
  description: string;
  unitPrice: number;
  vatPercent: number;
}

export interface InvoiceTotals {
  net: number;
  tax: number;
  gross: number;
}

/** What the owner enters in the form. The number and the seller come from the server. */
export interface InvoiceDraft {
  tenant: number;
  range: number;
  issueDate: string;
  deliveryPeriodStart: string;
  deliveryPeriodEnd: string;
  dueDate: string;
  currency: string;
  buyer: InvoiceBuyer;
  lines: InvoiceLine[];
}

/** The invoice JSON that rbe/erechnung reads (its ADR-0009). */
export interface InvoiceJson {
  invoiceNumber: string;
  issueDate: string;
  deliveryPeriodStart: string;
  deliveryPeriodEnd: string;
  dueDate: string;
  currency: string;
  seller: Omit<InvoiceSeller, "tenant" | "template">;
  buyer: InvoiceBuyer;
  lines: InvoiceLine[];
  totals: InvoiceTotals;
}

export type InvoiceState = "draft" | "sent";

/** One row of `GET /api/invoices` (decision 6). */
export interface InvoiceRow {
  number: string;
  state: InvoiceState;
  /** `null` when the invoice JSON of the number is missing or unreadable. */
  invoice: InvoiceJson | null;
  hasPdf: boolean;
}

export interface InvoiceList {
  invoices: InvoiceRow[];
}

/** The answer of create, change, and render. */
export interface InvoiceRendered {
  number: string;
  /** `null` when the PDF is ready; otherwise a German text that names the program and the step. */
  problem: string | null;
}

/** A buyer of rbe/erechnung: two tenants can give the same customer number (its ADR-2027-01-01-swc). */
export interface BuyerReference {
  tenant: number;
  /** The customer number. */
  buyer: string;
}

/** One buyer of the stored invoices with its link to a person of OrgMe. */
export interface LinkedBuyer extends BuyerReference {
  name: string;
  invoices: number;
  /** The id of the person of OrgMe. Missing without a link. */
  person?: string;
}

/** Body of `GET /buyers` of rbe/erechnung. */
export interface BuyerList {
  buyers: LinkedBuyer[];
}
