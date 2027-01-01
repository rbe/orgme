/**
 * The client of `/api/invoices` (ADR-2026-12-19-pr2). Errors carry the German
 * text of the server, which names the program and the step.
 */

import type {
  BuyerList,
  BuyerReference,
  InvoiceDraft,
  InvoiceList,
  InvoiceRendered,
  InvoiceSeller,
  InvoiceSellerList,
  LinkedBuyer,
} from "../../../../shared/src/invoices/invoiceTypes.ts";

import { storeRequest } from "../../core/lib/storeRequest.ts";

const BASE = "/api/invoices";

/** The buyers and their links are in rbe/erechnung. OrgMe passes the call on (ADR-0025 decision 4). */
const BUYERS = "/api/subsystems/erechnung/buyers";

async function send<T>(
  method: string,
  url: string,
  body?: unknown,
  raw?: Blob,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: raw
      ? { "Content-Type": "application/octet-stream" }
      : body === undefined
        ? {}
        : { "Content-Type": "application/json" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    ...init,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? res.statusText);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

/** Writes a change of a form that stores each change at once. */
const store = <T>(url: string, body: unknown) =>
  send<T>("PUT", url, body, undefined, storeRequest(JSON.stringify(body)));

export const invoiceApi = {
  list: () => send<InvoiceList>("GET", BASE),
  create: (draft: InvoiceDraft) => send<InvoiceRendered>("POST", BASE, draft),
  /** Stores a change. The PDF is then out of date until `render`. */
  change: (number: string, draft: InvoiceDraft) =>
    store<InvoiceRendered>(`${BASE}/${number}?render=false`, draft),
  render: (number: string) =>
    send<InvoiceRendered>("POST", `${BASE}/${number}/render`),
  markSent: (number: string) => send<void>("POST", `${BASE}/${number}/sent`),
  remove: (number: string) => send<void>("DELETE", `${BASE}/${number}`),
  pdfUrl: (number: string) => `${BASE}/${number}/pdf`,
  sellers: () => send<InvoiceSellerList>("GET", `${BASE}/sellers`),
  saveSeller: (seller: InvoiceSeller) =>
    store<InvoiceSeller>(`${BASE}/sellers/${seller.tenant}`, seller),
  uploadTemplate: (tenant: number, file: Blob) =>
    send<void>("PUT", `${BASE}/sellers/${tenant}/template`, undefined, file),
  buyers: () => send<BuyerList>("GET", BUYERS),
  linkBuyer: ({ tenant, buyer }: BuyerReference, person: string) =>
    send<LinkedBuyer>("POST", `${BUYERS}/link`, { tenant, buyer, person }),
  unlinkBuyer: ({ tenant, buyer }: BuyerReference) =>
    send<LinkedBuyer>("POST", `${BUYERS}/unlink`, { tenant, buyer }),
};

export const INVOICES_QUERY_KEY = ["invoices"] as const;
export const SELLERS_QUERY_KEY = ["invoices", "sellers"] as const;
/** Below "invoices": a write to an invoice can change the buyers. */
export const BUYERS_QUERY_KEY = ["invoices", "buyers"] as const;
