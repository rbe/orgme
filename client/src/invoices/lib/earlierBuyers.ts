import type {
  InvoiceBuyer,
  InvoiceRow,
} from "../../../../shared/src/invoices/invoiceTypes.ts";

/** The buyers of earlier invoices, one for each name, newest first. */
export function earlierBuyers(rows: readonly InvoiceRow[]): InvoiceBuyer[] {
  const seen = new Map<string, InvoiceBuyer>();
  for (const row of rows) {
    const buyer = row.invoice?.buyer;
    if (buyer && !seen.has(buyer.name)) seen.set(buyer.name, buyer);
  }
  return [...seen.values()];
}
