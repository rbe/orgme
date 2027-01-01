/**
 * The request of rbe/odisee26 that fills the template of a seller with an
 * invoice JSON (ADR-2026-12-19-pr2 decision 3): each scalar is a user field
 * named by its path, and the lines fill the text table `lines` from row 2.
 */

import {
  germanAmount,
  lineNetCents,
} from "../../../shared/src/invoices/invoiceTotals.ts";
import type { InvoiceJson } from "../../../shared/src/invoices/invoiceTypes.ts";

/** The text table of the lines and its columns, in order (decision 3). */
export const LINES_TABLE = "lines";
const LINE_COLUMNS = ["A", "B", "C", "D", "E", "F"] as const;
/** Fields whose value is an amount and so a German amount text. */
const AMOUNT_PATHS = new Set(["totals.net", "totals.tax", "totals.gross"]);

type Instruction =
  | { instruction: "userfield"; name: string; value: string }
  | { instruction: "table"; name: string; coordinate: string; value: string };

/** Each scalar of `value` as a pair of its dotted path and its text. Arrays are left out. */
export function scalarFields(
  value: Record<string, unknown>,
  prefix = "",
): [string, string][] {
  const fields: [string, string][] = [];
  for (const [key, item] of Object.entries(value)) {
    const path = prefix === "" ? key : `${prefix}.${key}`;
    if (Array.isArray(item)) continue;
    if (typeof item === "object" && item !== null) {
      fields.push(...scalarFields(item as Record<string, unknown>, path));
    } else if (item !== undefined && item !== null) {
      fields.push([path, fieldText(path, item)]);
    }
  }
  return fields;
}

function fieldText(path: string, item: unknown): string {
  if (AMOUNT_PATHS.has(path) && typeof item === "number")
    return germanAmount(item);
  return String(item);
}

/** The cells of line `index` (0 based) in the columns A to F. */
function lineCells(invoice: InvoiceJson, index: number): Instruction[] {
  const line = invoice.lines[index];
  const net = Number(lineNetCents(line)) / 100;
  const values = [
    String(line.quantity).replace(".", ","),
    line.name,
    line.description,
    germanAmount(line.unitPrice),
    String(line.vatPercent).replace(".", ","),
    germanAmount(net),
  ];
  return values.map((value, column) => ({
    instruction: "table",
    name: LINES_TABLE,
    coordinate: `${LINE_COLUMNS[column]}${index + 2}`,
    value,
  }));
}

/** The JSON request of `POST /document/generate` for `invoice` and the template `template`. */
export function odiseeRequestOf(
  invoice: InvoiceJson,
  template: string,
): unknown {
  const userfields: Instruction[] = scalarFields(
    invoice as unknown as Record<string, unknown>,
  ).map(([name, value]) => ({ instruction: "userfield", name, value }));
  const cells = invoice.lines.flatMap((_line, index) =>
    lineCells(invoice, index),
  );
  return {
    request: {
      name: invoice.invoiceNumber,
      template: { name: template, outputFormat: "pdf", revision: "LATEST" },
      instructions: [...userfields, ...cells],
      output: {
        format: { type: "pdf", options: [{ name: "pdf-version", value: "3" }] },
      },
    },
  };
}
