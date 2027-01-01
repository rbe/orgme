/**
 * Totals of an invoice with the rules of rbe/erechnung (`InvoiceTotals`,
 * ADR-2026-12-19-pr2 decision 4): the net of a line is rounded to cents, the
 * tax is rounded once for each VAT rate on the summed net. The sums use
 * integers, so no binary fraction changes a cent.
 */

import type { InvoiceLine, InvoiceTotals } from "./invoiceTypes.ts";

/** Decimal places that the form accepts for a quantity, a price, or a rate. */
const SCALE = 6;
const UNIT = 10n ** BigInt(SCALE);

/** `value` as an integer of millionths. */
function scaled(value: number): bigint {
  return BigInt(Math.round(value * Number(UNIT)));
}

/** `value / divisor`, rounded half up, for values that are not negative. */
function divideHalfUp(value: bigint, divisor: bigint): bigint {
  return (value * 2n + divisor) / (divisor * 2n);
}

/** The net of one line in cents. */
export function lineNetCents(line: InvoiceLine): bigint {
  const product = scaled(line.quantity) * scaled(line.unitPrice);
  return divideHalfUp(product, (UNIT * UNIT) / 100n);
}

/** The VAT rate that applies, in millionths of a percent. A small business charges none. */
function appliedRate(line: InvoiceLine, smallBusiness: boolean): bigint {
  return smallBusiness ? 0n : scaled(line.vatPercent);
}

/** The totals that erechnung writes into the ZUGFeRD XML for these lines. */
export function invoiceTotals(
  lines: InvoiceLine[],
  smallBusiness: boolean,
): InvoiceTotals {
  const netByRate = new Map<bigint, bigint>();
  let net = 0n;
  for (const line of lines) {
    const cents = lineNetCents(line);
    net += cents;
    const rate = appliedRate(line, smallBusiness);
    netByRate.set(rate, (netByRate.get(rate) ?? 0n) + cents);
  }
  let tax = 0n;
  for (const [rate, cents] of netByRate) {
    tax += divideHalfUp(cents * rate, UNIT * 100n);
  }
  return {
    net: Number(net) / 100,
    tax: Number(tax) / 100,
    gross: Number(net + tax) / 100,
  };
}

/** An amount as German text with two decimals, such as `1.234,50`. */
export function germanAmount(value: number): string {
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
