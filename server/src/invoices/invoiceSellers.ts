/**
 * The sellers of the invoices, one for each tenant digit, in the setting
 * `invoiceSellers` (ADR-2026-12-19-pr2 decision 1).
 */

import { getStore } from "../core/store.ts";
import type { InvoiceSeller } from "../../../shared/src/invoices/invoiceTypes.ts";

export const SELLERS_SETTING = "invoiceSellers";

/** The settings store as the invoice routes need it. Tests pass a map. */
export interface SettingStore {
  get(key: string): string | undefined;
  set(key: string, value: string): void;
}

/** The settings of the running OrgMe as the store of the invoices. */
export function orgMeSettings(): SettingStore {
  return {
    get: (key) => getStore().getSetting(key),
    set: (key, value) => getStore().setSetting(key, value),
  };
}

/** Texts that every seller needs, as erechnung reads them (`InvoiceJson.seller`). */
const REQUIRED_TEXTS = [
  "name",
  "address",
  "zip",
  "city",
  "country",
  "taxId",
  "iban",
  "bic",
  "template",
] as const;
const OPTIONAL_TEXTS = ["contact", "vatId"] as const;

/** True when `tenant` is a tenant digit of an invoice number (`M`, 1 to 9). */
export function isTenant(tenant: unknown): tenant is number {
  return (
    Number.isInteger(tenant) &&
    (tenant as number) >= 1 &&
    (tenant as number) <= 9
  );
}

/** The stored sellers, ordered by tenant. A malformed setting is an empty list. */
export function readSellers(store: SettingStore): InvoiceSeller[] {
  const raw = store.get(SELLERS_SETTING);
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((s: unknown) =>
      isTenant((s as InvoiceSeller)?.tenant)
        ? sellerOf(s, (s as InvoiceSeller).tenant)
        : null,
    )
    .filter((s): s is InvoiceSeller => typeof s === "object" && s !== null)
    .sort((a, b) => a.tenant - b.tenant);
}

/** The seller of `tenant`, or `undefined`. */
export function sellerOfTenant(
  store: SettingStore,
  tenant: number,
): InvoiceSeller | undefined {
  return readSellers(store).find((s) => s.tenant === tenant);
}

/** Stores `seller` in place of the seller of its tenant. */
export function storeSeller(store: SettingStore, seller: InvoiceSeller): void {
  const others = readSellers(store).filter((s) => s.tenant !== seller.tenant);
  const sellers = [...others, seller].sort((a, b) => a.tenant - b.tenant);
  store.set(SELLERS_SETTING, JSON.stringify(sellers));
}

/** The checked seller of `tenant` from a request body, or a German text for `400`. */
export function sellerOf(
  body: unknown,
  tenant: number,
): InvoiceSeller | string {
  if (typeof body !== "object" || body === null) return "Der Absender fehlt";
  const b = body as Record<string, unknown>;
  const seller: Record<string, unknown> = { tenant };
  for (const key of REQUIRED_TEXTS) {
    const value = typeof b[key] === "string" ? (b[key] as string).trim() : "";
    if (value === "") return `Das Feld ${key} des Absenders fehlt`;
    seller[key] = value;
  }
  for (const key of OPTIONAL_TEXTS) {
    seller[key] = typeof b[key] === "string" ? (b[key] as string).trim() : "";
  }
  seller.smallBusiness = b.smallBusiness === true;
  if (!seller.smallBusiness && seller.vatId === "")
    return "Ohne Kleinunternehmerregelung braucht der Absender eine USt-IdNr. (vatId)";
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(seller.template as string))
    return "Der Vorlagenname darf nur Buchstaben, Ziffern, Punkt, Strich und Unterstrich enthalten";
  return seller as unknown as InvoiceSeller;
}
