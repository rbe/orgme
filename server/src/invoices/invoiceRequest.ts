/**
 * Completes what the user told the assistant to the form of an invoice
 * (ADR-2026-12-19-pr2 decision 8). OrgMe fills what it knows, and names what
 * only the user knows, so the model has no reason to make a value up.
 */

import { addDaysToKey, isDateKey } from "../../../shared/src/kernel/dateKey.ts";
import type {
  InvoiceBuyer,
  InvoiceDraft,
  InvoiceJson,
  InvoiceLine,
  InvoiceSeller,
} from "../../../shared/src/invoices/invoiceTypes.ts";

/** Days from the invoice date to the payment, when the user names no date. */
const PAYMENT_DAYS = 14;
const DEFAULT_RANGE = 1;
const DEFAULT_VAT_PERCENT = 19;
const DEFAULT_COUNTRY = "DE";

const BUYER_FIELDS = [
  ["name", "name of the buyer"],
  ["id", "customer number of the buyer"],
  ["address", "street and house number of the buyer"],
  ["zip", "postcode of the buyer"],
  ["city", "city of the buyer"],
] as const;

/** The parts of an invoice that the user can leave out. */
export type InvoiceRequest = Partial<Omit<InvoiceDraft, "buyer" | "lines">> & {
  buyer?: Partial<InvoiceBuyer>;
  lines: (Pick<InvoiceLine, "name" | "unitPrice"> & Partial<InvoiceLine>)[];
};

/** What OrgMe knows: the sellers, the stored invoices, and the day. */
export interface InvoiceKnowledge {
  sellers: readonly InvoiceSeller[];
  invoices: readonly InvoiceJson[];
  today: string;
}

/** The form to check, or what the user still has to say. */
export type CompletedRequest = { draft: unknown } | { missing: string[] };

function sellerOfRequest(
  { tenant }: InvoiceRequest,
  sellers: readonly InvoiceSeller[],
): InvoiceSeller | undefined {
  if (tenant === undefined)
    return sellers.length === 1 ? sellers[0] : undefined;
  return sellers.find((s) => s.tenant === tenant);
}

function missingSeller(sellers: readonly InvoiceSeller[]): string {
  return sellers.length === 0
    ? "a seller: the user adds it in Einstellungen"
    : `the seller: ${sellers.map((s) => `${s.tenant} ${s.name}`).join(", ")}`;
}

/** The invoices of `tenant`, newest invoice date first. Two sellers can use one customer number for two customers. */
function invoicesOf(
  tenant: number,
  invoices: readonly InvoiceJson[],
): InvoiceJson[] {
  return invoices
    .filter((i) => i.invoiceNumber.startsWith(String(tenant)))
    .sort((a, b) => b.issueDate.localeCompare(a.issueDate));
}

const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** The fields of `buyer` that hold a text. A model can send empty ones. */
function givenFields(buyer: Partial<InvoiceBuyer>): Partial<InvoiceBuyer> {
  return Object.fromEntries(
    Object.entries(buyer).filter(([, value]) => value?.trim()),
  );
}

/** The newest form of each earlier buyer with this customer number, or else this name. */
function earlierBuyers(
  { id, name }: Partial<InvoiceBuyer>,
  invoices: readonly InvoiceJson[],
): InvoiceBuyer[] {
  const byId = new Map<string, InvoiceBuyer>();
  for (const { buyer } of invoices) {
    const fits = id ? buyer.id === id : name && sameName(buyer.name, name);
    if (fits && !byId.has(buyer.id)) byId.set(buyer.id, buyer);
  }
  return [...byId.values()];
}

/** The buyer with the fields of the earlier invoice, and what the user still has to say about it. */
function buyerOfRequest(
  given: Partial<InvoiceBuyer>,
  invoices: readonly InvoiceJson[],
): { buyer: Partial<InvoiceBuyer>; missing: string[] } {
  const [known, ...others] = earlierBuyers(given, invoices);
  if (others.length > 0) {
    const choices = [known, ...others].map((b) => `${b.id} in ${b.city}`);
    return {
      buyer: given,
      missing: [`which ${known.name}: ${choices.join(", ")}`],
    };
  }
  if (known && given.name && !sameName(known.name, given.name))
    return {
      buyer: given,
      missing: [
        `the right customer number: ${known.id} belongs to ${known.name}`,
      ],
    };
  const start: Partial<InvoiceBuyer> = known ?? { country: DEFAULT_COUNTRY };
  const buyer = { ...start, ...given, name: known?.name ?? given.name };
  return {
    buyer,
    missing: BUYER_FIELDS.filter(([key]) => !buyer[key]).map(
      ([, what]) => what,
    ),
  };
}

/** The number range of the newest invoice: digits 2 and 3 of its number. */
function lastRange([newest]: readonly InvoiceJson[]): number {
  return newest ? Number(newest.invoiceNumber.slice(1, 3)) : DEFAULT_RANGE;
}

/** The payment day for `issueDate`. The check of the form refuses a date that is none. */
function paymentDay(issueDate: string): string {
  return isDateKey(issueDate)
    ? addDaysToKey(issueDate, PAYMENT_DAYS)
    : issueDate;
}

/** `line` with quantity and VAT rate. A small business never shows VAT. */
function lineOfRequest(
  line: InvoiceRequest["lines"][number],
  smallBusiness: boolean,
) {
  const full = { quantity: 1, vatPercent: DEFAULT_VAT_PERCENT, ...line };
  return smallBusiness ? { ...full, vatPercent: 0 } : full;
}

/** The form for `request`, or the parts that only the user knows. */
export function completeRequest(
  request: InvoiceRequest,
  { sellers, invoices, today }: InvoiceKnowledge,
): CompletedRequest {
  const seller = sellerOfRequest(request, sellers);
  const earlier = seller ? invoicesOf(seller.tenant, invoices) : [];
  const { buyer, missing: missingBuyer } = buyerOfRequest(
    givenFields(request.buyer ?? {}),
    earlier,
  );
  const hasPeriod = request.deliveryPeriodStart && request.deliveryPeriodEnd;
  const missing = [
    ...(seller ? [] : [missingSeller(sellers)]),
    ...missingBuyer,
    ...(hasPeriod ? [] : ["first and last day of the service"]),
  ];
  if (!seller || missing.length > 0) return { missing };

  const issueDate = request.issueDate ?? today;
  return {
    draft: {
      ...request,
      tenant: seller.tenant,
      range: request.range ?? lastRange(earlier),
      issueDate,
      dueDate: request.dueDate ?? paymentDay(issueDate),
      buyer,
      lines: request.lines.map((l) => lineOfRequest(l, seller.smallBusiness)),
    },
  };
}
