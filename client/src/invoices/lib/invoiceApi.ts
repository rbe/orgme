/**
 * The client of `/api/invoices` (ADR-2026-12-19-pr2). Errors carry the German
 * text of the server, which names the program and the step.
 */

import type {
  InvoiceDraft,
  InvoiceList,
  InvoiceRendered,
  InvoiceSeller,
  InvoiceSellerList,
} from "../../../../shared/src/invoices/invoiceTypes.ts";

const BASE = "/api/invoices";

async function send<T>(
  method: string,
  url: string,
  body?: unknown,
  raw?: Blob,
): Promise<T> {
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers: raw
      ? { "Content-Type": "application/octet-stream" }
      : body === undefined
        ? {}
        : { "Content-Type": "application/json" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? res.statusText);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export const invoiceApi = {
  list: () => send<InvoiceList>("GET", ""),
  create: (draft: InvoiceDraft) => send<InvoiceRendered>("POST", "", draft),
  change: (number: string, draft: InvoiceDraft) =>
    send<InvoiceRendered>("PUT", `/${number}`, draft),
  render: (number: string) =>
    send<InvoiceRendered>("POST", `/${number}/render`),
  markSent: (number: string) => send<void>("POST", `/${number}/sent`),
  remove: (number: string) => send<void>("DELETE", `/${number}`),
  pdfUrl: (number: string) => `${BASE}/${number}/pdf`,
  sellers: () => send<InvoiceSellerList>("GET", "/sellers"),
  saveSeller: (seller: InvoiceSeller) =>
    send<InvoiceSeller>("PUT", `/sellers/${seller.tenant}`, seller),
  uploadTemplate: (tenant: number, file: Blob) =>
    send<void>("PUT", `/sellers/${tenant}/template`, undefined, file),
};

export const INVOICES_QUERY_KEY = ["invoices"] as const;
export const SELLERS_QUERY_KEY = ["invoices", "sellers"] as const;
