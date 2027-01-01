import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { localDateKey } from "../../../shared/src/kernel/dateKey.ts";
import { invoiceTotals } from "../../../shared/src/invoices/invoiceTotals.ts";
import type {
  InvoiceDraft,
  InvoiceRendered,
} from "../../../shared/src/invoices/invoiceTypes.ts";
import { invoiceDraftOf, isInvoiceNumber } from "./invoiceDraft.ts";
import {
  createInvoice,
  finishInvoice,
  listInvoices,
  patchInvoice,
} from "./invoiceFlow.ts";
import { completeRequest, type InvoiceRequest } from "./invoiceRequest.ts";
import { InvoiceProblem } from "./invoicePrograms.ts";
import type { SubsystemTool } from "../subsystems/subsystemTools.ts";
import {
  orgMeSettings,
  readSellers,
  type SettingStore,
} from "./invoiceSellers.ts";

/**
 * The invoice tools of the assistant and `/mcp` (ADR-2026-12-19-pr2 decision
 * 8). OrgMe owns them and not rbe/erechnung, because OrgMe holds the sellers
 * and runs the invoice flow. Reading and deleting are tools of rbe/erechnung. A refused request
 * comes back as `{ error }`, never as a throw.
 */

/** The tools that write; `/mcp` marks them `readOnlyHint: false`. */
export const INVOICE_WRITE_TOOL_NAMES = [
  "create_invoice_draft",
  "change_invoice_draft",
  "mark_invoice_sent",
] as const;

/** The write that nobody can take back; `/mcp` marks it as destructive. */
export const INVOICE_FINAL_TOOL_NAME = "mark_invoice_sent";

const dateArg = (what: string) => z.string().describe(`${what} (YYYY-MM-DD)`);

const buyerFields = {
  id: z.string().describe("Customer number"),
  name: z.string(),
  address: z.string().describe("Street and house number"),
  zip: z.string(),
  city: z.string(),
  country: z.string().describe("Two letters, such as DE"),
  contactName: z.string().optional(),
  email: z.string().optional(),
};

const linesArg = z
  .array(
    z.object({
      quantity: z.number(),
      name: z.string(),
      description: z.string().optional(),
      unitPrice: z.number().describe("Net price of one unit"),
      vatPercent: z.number().describe("Such as 19, 7, or 0"),
    }),
  )
  .min(1);

const draftFields = {
  issueDate: dateArg("Invoice date"),
  deliveryPeriodStart: dateArg("First day of the service"),
  deliveryPeriodEnd: dateArg("Last day of the service"),
  dueDate: dateArg("Payment due"),
  currency: z.string().optional().describe("EUR when you leave it out"),
  lines: linesArg,
};

/** Only `lines` is required: with nothing required, a small model filled every field in. */
const createArgs = z.object({
  tenant: z
    .number()
    .int()
    .optional()
    .describe("From list_invoice_sellers; needed only with several sellers"),
  range: z
    .number()
    .int()
    .optional()
    .describe("Number range 0 to 99, only when the user names one"),
  ...z.object(draftFields).partial().shape,
  buyer: z
    .object(buyerFields)
    .partial()
    .optional()
    .describe("Only what the user said. The name is enough for a known buyer"),
  lines: z
    .array(
      z.object({
        name: z.string().describe("What the invoice is for"),
        unitPrice: z.number().describe("Net; 16.345 € in German is 16345"),
        quantity: z.number().optional(),
        description: z.string().optional(),
        vatPercent: z.number().optional(),
      }),
    )
    .min(1),
});

const changeArgs = z.object({
  number: z.string().describe("The invoice number"),
  ...z.object(draftFields).partial().shape,
  buyer: z.object(buyerFields).partial().optional(),
});

/** The way back to a PDF, because a model otherwise tries a document tool of odisee26. */
const MAKE_PDF_LATER =
  "Tell the user the problem. When it is solved, call change_invoice_draft with only this number to make the PDF.";

/** What a tool answers about a written draft. `pdf` is a path of OrgMe that the owner can open. */
function writtenDraft({ number, problem }: InvoiceRendered) {
  return problem === null
    ? { number, state: "draft", pdf: `/api/invoices/${number}/pdf` }
    : { number, state: "draft", pdf: null, problem, next: MAKE_PDF_LATER };
}

async function answered(run: () => Promise<object>): Promise<string> {
  try {
    return JSON.stringify(await run());
  } catch (e) {
    if (e instanceof InvoiceProblem)
      return JSON.stringify({ error: e.message });
    throw e;
  }
}

function checkedDraft(body: unknown) {
  const draft = invoiceDraftOf(body);
  if (typeof draft === "string") throw new InvoiceProblem(400, draft);
  return draft;
}

/** The values of a new draft, so that the model can tell what OrgMe filled in. */
function usedValues(draft: InvoiceDraft, store: SettingStore) {
  const seller = readSellers(store).find((s) => s.tenant === draft.tenant);
  return {
    seller: seller?.name,
    buyer: draft.buyer,
    range: draft.range,
    vatPercent: draft.lines.map((line) => line.vatPercent),
    issueDate: draft.issueDate,
    dueDate: draft.dueDate,
    deliveryPeriod: `${draft.deliveryPeriodStart} to ${draft.deliveryPeriodEnd}`,
    currency: draft.currency,
    ...invoiceTotals(draft.lines, seller?.smallBusiness ?? false),
  };
}

/** Creates a draft from what the user said, or answers what is missing and writes nothing. */
async function createFromRequest(
  dataRoot: string,
  store: SettingStore,
  request: InvoiceRequest,
) {
  const { invoices } = await listInvoices(dataRoot);
  const completed = completeRequest(request, {
    sellers: readSellers(store),
    invoices: invoices.flatMap(({ invoice }) => invoice ?? []),
    today: localDateKey(),
  });
  if ("missing" in completed)
    return {
      state: "not created",
      missing: completed.missing,
      next: "Ask the user for exactly these. Make values up only when the user asks for example values.",
    };
  const draft = checkedDraft(completed.draft);
  return {
    ...writtenDraft(await createInvoice(dataRoot, store, draft)),
    used: usedValues(draft, store),
  };
}

function checkedNumber(number: string): string {
  if (!isInvoiceNumber(number))
    throw new InvoiceProblem(
      400,
      "Die Rechnungsnummer muss die Form MNNZZZZ haben",
    );
  return number;
}

/** The invoice tools for the data root `dataRoot` and the settings `store`. */
export function createInvoiceTools(dataRoot: string, store: SettingStore) {
  return [
    tool(
      async () =>
        JSON.stringify({
          sellers: readSellers(store).map(({ tenant, name, city }) => ({
            tenant,
            name,
            city,
          })),
        }),
      {
        name: "list_invoice_sellers",
        description:
          "Lists the sellers (Absender) that the owner can write invoices for, each with its tenant.",
        schema: z.object({}),
      },
    ),
    tool((args) => answered(() => createFromRequest(dataRoot, store, args)), {
      name: "create_invoice_draft",
      description:
        "Writes an outgoing invoice (Rechnung) as a draft and makes its PDF. Use it whenever the user wants an invoice; it needs no template from you. Call it at once with only the values that the user said, and leave out all others: OrgMe fills in the seller, the number, the dates of today and in 14 days, VAT, and a known buyer. When something is missing, it writes nothing and says what to ask. Afterwards tell the user the values in used, and link pdf.",
      schema: createArgs,
    }),
    tool(
      ({ number, ...changes }) =>
        answered(async () =>
          writtenDraft(
            await patchInvoice(dataRoot, store, checkedNumber(number), changes),
          ),
        ),
      {
        name: "change_invoice_draft",
        description:
          "Makes the PDF of an invoice draft again, and changes the draft. With the number alone it only makes the PDF, such as after the user uploaded a template. To change the draft, give only the fields that change; lines replaces all lines. A sent invoice stays as it is.",
        schema: changeArgs,
      },
    ),
    tool(
      ({ number }) =>
        answered(async () => {
          await finishInvoice(dataRoot, checkedNumber(number));
          return { number, state: "sent" };
        }),
      {
        name: INVOICE_FINAL_TOOL_NAME,
        description:
          "Marks one invoice as sent. Nobody can take this back: the invoice can then not be changed or deleted, and its number is final. Call it only when the user asks for exactly this and it is clear which invoice they mean; otherwise ask first. It sends no mail.",
        schema: z.object({
          number: z.string().describe("The invoice number"),
        }),
      },
    ),
  ];
}

/**
 * Why a tool of odisee26 may not use `args`, or `null`. A document from the
 * invoice template of a seller looks like an invoice, but it has no number and
 * is in no list, so the model has to take the invoice tool (owner report,
 * 2026-12-31).
 */
export function refusedInvoiceTemplate(
  { entry }: SubsystemTool,
  args: Record<string, unknown>,
  subsystemTools: readonly SubsystemTool[],
): string | null {
  if (entry.name !== "odisee26" || !besideErechnung(subsystemTools))
    return null;
  const isInvoiceTemplate = readSellers(orgMeSettings()).some(
    (seller) => seller.template === args.name,
  );
  return isInvoiceTemplate
    ? `Not done: ${String(args.name)} is the invoice template of OrgMe, and a document from it is no invoice. Call create_invoice_draft now with the values that you have; it names what is missing.`
    : null;
}

function besideErechnung(subsystemTools: readonly SubsystemTool[]): boolean {
  return subsystemTools.some(({ entry }) => entry.name === "erechnung");
}

/**
 * The invoice tools of one turn: they are there only beside the tools of
 * erechnung, so when it runs and its switch is on (ADR-0025 decision 10).
 */
export function enabledInvoiceTools(
  dataRoot: string,
  subsystemTools: readonly SubsystemTool[],
) {
  return besideErechnung(subsystemTools)
    ? createInvoiceTools(dataRoot, orgMeSettings())
    : [];
}
