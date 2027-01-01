/**
 * The invoice flow of OrgMe (ADR-2026-12-19-pr2 decisions 2 and 4 to 7):
 * rbe/erechnung gives the number and keeps the files, rbe/odisee26 fills the
 * template. OrgMe stores no invoice data of its own.
 */

import type {
  InvoiceBuyer,
  InvoiceDraft,
  InvoiceJson,
  InvoiceLine,
  InvoiceList,
  InvoiceRendered,
  InvoiceRow,
  InvoiceSeller,
} from "../../../shared/src/invoices/invoiceTypes.ts";
import type { Caller } from "../subsystems/subsystemCaller.ts";
import {
  invoiceDraftOf,
  invoiceJsonOf,
  rangeOfNumber,
} from "./invoiceDraft.ts";
import {
  callProgram,
  callProgramBytes,
  callProgramJson,
  InvoiceProblem,
  programCaller,
} from "./invoicePrograms.ts";
import { sellerOfTenant, type SettingStore } from "./invoiceSellers.ts";
import { odiseeRequestOf } from "./odiseeRequest.ts";

/** The most bytes of a template, as the upload limit of the files of erechnung. */
export const MAX_TEMPLATE_BYTES = 25 * 1024 * 1024;

const jsonFile = (number: string) => `invoices/${number}.json`;
const odiseePdfFile = (number: string) => `invoices/${number}.odisee.pdf`;
const pdfFile = (number: string) => `invoices/${number}.pdf`;
const fileRoute = (name: string) =>
  `/files/${name.split("/").map(encodeURIComponent).join("/")}`;

interface IssuedNumber {
  number: string;
  sent: boolean;
}

/** The given numbers of erechnung with their sent mark (rule 9 of its ADR-0011). */
async function issuedNumbers(erechnung: Caller): Promise<IssuedNumber[]> {
  const body = (await callProgramJson(erechnung, {
    program: "erechnung",
    step: "Rechnungsnummern lesen",
    method: "GET",
    path: "/invoice-numbers",
  })) as { numbers?: unknown };
  if (!Array.isArray(body?.numbers))
    throw new InvoiceProblem(
      502,
      "erechnung: die Liste der Rechnungsnummern hat nicht die erwartete Form.",
    );
  return body.numbers.filter(
    (n): n is IssuedNumber =>
      typeof (n as IssuedNumber).number === "string" &&
      typeof (n as IssuedNumber).sent === "boolean",
  );
}

/** The names of the files of the folder `invoices/` of erechnung. */
async function invoiceFiles(erechnung: Caller): Promise<Set<string>> {
  const body = (await callProgramJson(erechnung, {
    program: "erechnung",
    step: "Dateien lesen",
    method: "GET",
    path: "/files",
  })) as { files?: { name?: unknown }[] };
  const names = (body?.files ?? [])
    .map((f) => f.name)
    .filter((n) => typeof n === "string");
  return new Set(names as string[]);
}

/** The invoice JSON of `number`, or `null` when it is missing or not JSON. */
async function readInvoiceJson(
  erechnung: Caller,
  number: string,
): Promise<InvoiceJson | null> {
  try {
    const bytes = await callProgramBytes(erechnung, {
      program: "erechnung",
      step: "Rechnung lesen",
      method: "GET",
      path: fileRoute(jsonFile(number)),
    });
    return JSON.parse(bytes.toString("utf8")) as InvoiceJson;
  } catch (e) {
    if (e instanceof InvoiceProblem && e.status === 404) return null;
    if (e instanceof SyntaxError) return null;
    throw e;
  }
}

/** Every invoice, newest number first (decision 6). */
export async function listInvoices(dataRoot: string): Promise<InvoiceList> {
  const erechnung = programCaller(dataRoot, "erechnung");
  const numbers = await issuedNumbers(erechnung);
  const files = await invoiceFiles(erechnung);
  const invoices: InvoiceRow[] = [];
  for (const { number, sent } of numbers) {
    invoices.push({
      number,
      state: sent ? "sent" : "draft",
      invoice: await readInvoiceJson(erechnung, number),
      hasPdf: files.has(pdfFile(number)),
    });
  }
  invoices.sort((a, b) => b.number.localeCompare(a.number));
  return { invoices };
}

/** The seller of `tenant`, or InvoiceProblem 409 when the settings have none. */
function sellerFor(store: SettingStore, tenant: number): InvoiceSeller {
  const seller = sellerOfTenant(store, tenant);
  if (!seller)
    throw new InvoiceProblem(
      409,
      `Für den Mandanten ${tenant} ist in den Einstellungen kein Absender gespeichert.`,
    );
  return seller;
}

async function writeFile(
  erechnung: Caller,
  name: string,
  body: string | Buffer,
  step: string,
): Promise<void> {
  await callProgram(erechnung, {
    program: "erechnung",
    step,
    method: "PUT",
    path: fileRoute(name),
    body,
    contentType: "application/octet-stream",
  });
}

/** The PDF/A-3 of `invoice` from the template of `seller`, without the XML. */
async function odiseePdf(
  dataRoot: string,
  invoice: InvoiceJson,
  seller: InvoiceSeller,
): Promise<Buffer> {
  const odisee = programCaller(dataRoot, "odisee26");
  try {
    return await callProgramBytes(odisee, {
      program: "odisee26",
      step: "PDF erzeugen",
      method: "POST",
      path: "/document/generate",
      body: JSON.stringify(odiseeRequestOf(invoice, seller.template)),
      contentType: "application/json",
    });
  } catch (e) {
    // A wrong url of odisee26 is a 404 too, and keeps its own message.
    if (
      e instanceof InvoiceProblem &&
      e.status === 404 &&
      e.message.includes("Template")
    )
      throw new InvoiceProblem(
        404,
        `Odisee hat keine Vorlage „${seller.template}“. Lade sie in den Einstellungen beim Absender ${seller.name} hoch und erzeuge dann das PDF.`,
      );
    throw e;
  }
}

/** Makes the PDF of `invoice` and adds the ZUGFeRD XML (decision 4). */
async function renderJson(
  dataRoot: string,
  erechnung: Caller,
  invoice: InvoiceJson,
  seller: InvoiceSeller,
): Promise<void> {
  const number = invoice.invoiceNumber;
  const pdf = await odiseePdf(dataRoot, invoice, seller);
  await writeFile(erechnung, odiseePdfFile(number), pdf, "PDF speichern");
  await callProgramJson(erechnung, {
    program: "erechnung",
    step: "ZUGFeRD-XML einbetten",
    method: "POST",
    path: "/invoices/embed",
    json: {
      json: jsonFile(number),
      pdf: odiseePdfFile(number),
      output: pdfFile(number),
    },
  });
}

/** Renders and turns a failed step into the problem text of the answer (decision 7). */
async function renderedAnswer(
  dataRoot: string,
  erechnung: Caller,
  invoice: InvoiceJson,
  seller: InvoiceSeller,
): Promise<InvoiceRendered> {
  try {
    await renderJson(dataRoot, erechnung, invoice, seller);
    return { number: invoice.invoiceNumber, problem: null };
  } catch (e) {
    if (!(e instanceof InvoiceProblem)) throw e;
    return { number: invoice.invoiceNumber, problem: e.message };
  }
}

/** Gives the next number, writes the invoice JSON, and renders it. */
export async function createInvoice(
  dataRoot: string,
  store: SettingStore,
  draft: InvoiceDraft,
): Promise<InvoiceRendered> {
  const seller = sellerFor(store, draft.tenant);
  const erechnung = programCaller(dataRoot, "erechnung");
  const given = (await callProgramJson(erechnung, {
    program: "erechnung",
    step: "Rechnungsnummer holen",
    method: "POST",
    path: "/invoice-numbers",
    json: { tenant: draft.tenant, range: draft.range },
  })) as { number?: unknown };
  if (typeof given?.number !== "string")
    throw new InvoiceProblem(
      502,
      "erechnung hat keine Rechnungsnummer gegeben.",
    );
  const invoice = invoiceJsonOf(given.number, draft, seller);
  await writeFile(
    erechnung,
    jsonFile(given.number),
    JSON.stringify(invoice, null, 2),
    "Rechnung speichern",
  );
  return renderedAnswer(dataRoot, erechnung, invoice, seller);
}

/** The draft `number`, or InvoiceProblem 404 when it was not given and 409 when it was sent. */
async function requireDraft(erechnung: Caller, number: string): Promise<void> {
  const issued = (await issuedNumbers(erechnung)).find(
    (n) => n.number === number,
  );
  if (!issued)
    throw new InvoiceProblem(404, `Die Rechnung ${number} gibt es nicht.`);
  if (issued.sent)
    throw new InvoiceProblem(
      409,
      `Die Rechnung ${number} ist versendet und bleibt, wie sie ist.`,
    );
}

/** The last step that runs for each draft number. */
const lastStep = new Map<string, Promise<unknown>>();

/**
 * Runs `step` after every earlier step on the draft `number`. Two changes at
 * the same time, as a model can ask for in one turn, would read the same JSON
 * and lose one, or put the XML of one into the PDF of the other.
 */
async function oneAtATime<T>(
  number: string,
  step: () => Promise<T>,
): Promise<T> {
  const before = lastStep.get(number) ?? Promise.resolve();
  const run = before.then(step, step);
  lastStep.set(number, run);
  try {
    return await run;
  } finally {
    if (lastStep.get(number) === run) lastStep.delete(number);
  }
}

/** Writes the changed form of the draft `number` and renders it again. */
export function changeInvoice(
  dataRoot: string,
  store: SettingStore,
  number: string,
  draft: InvoiceDraft,
): Promise<InvoiceRendered> {
  return oneAtATime(number, () => writeDraft(dataRoot, store, number, draft));
}

async function writeDraft(
  dataRoot: string,
  store: SettingStore,
  number: string,
  draft: InvoiceDraft,
): Promise<InvoiceRendered> {
  const erechnung = programCaller(dataRoot, "erechnung");
  await requireDraft(erechnung, number);
  const own = { ...draft, ...rangeOfNumber(number) };
  const seller = sellerFor(store, own.tenant);
  const invoice = invoiceJsonOf(number, own, seller);
  await writeFile(
    erechnung,
    jsonFile(number),
    JSON.stringify(invoice, null, 2),
    "Rechnung speichern",
  );
  return renderedAnswer(dataRoot, erechnung, invoice, seller);
}

/** The stored invoice JSON of `number`, or InvoiceProblem 404. */
async function requireInvoiceJson(
  erechnung: Caller,
  number: string,
): Promise<InvoiceJson> {
  const invoice = await readInvoiceJson(erechnung, number);
  if (!invoice)
    throw new InvoiceProblem(
      404,
      `Zur Rechnung ${number} fehlt die Datei ${jsonFile(number)}.`,
    );
  return invoice;
}

/** The fields of a draft to change. A field that is missing stays as it is; `lines` replaces all lines. */
export type InvoiceChanges = Partial<Omit<InvoiceDraft, "buyer" | "lines">> & {
  buyer?: Partial<InvoiceBuyer>;
  lines?: Partial<InvoiceLine>[];
};

/** Changes only the given fields of the draft `number` and renders it again. */
export function patchInvoice(
  dataRoot: string,
  store: SettingStore,
  number: string,
  changes: InvoiceChanges,
): Promise<InvoiceRendered> {
  return oneAtATime(number, () =>
    writeChanges(dataRoot, store, number, changes),
  );
}

async function writeChanges(
  dataRoot: string,
  store: SettingStore,
  number: string,
  changes: InvoiceChanges,
): Promise<InvoiceRendered> {
  const erechnung = programCaller(dataRoot, "erechnung");
  await requireDraft(erechnung, number);
  const stored = await requireInvoiceJson(erechnung, number);
  const draft = invoiceDraftOf({
    ...stored,
    ...changes,
    ...rangeOfNumber(number),
    buyer: { ...stored.buyer, ...changes.buyer },
  });
  if (typeof draft === "string") throw new InvoiceProblem(400, draft);
  return writeDraft(dataRoot, store, number, draft);
}

/** Renders the stored invoice JSON of the draft `number` again. */
export function renderInvoice(
  dataRoot: string,
  store: SettingStore,
  number: string,
): Promise<InvoiceRendered> {
  return oneAtATime(number, () => renderDraft(dataRoot, store, number));
}

async function renderDraft(
  dataRoot: string,
  store: SettingStore,
  number: string,
): Promise<InvoiceRendered> {
  const erechnung = programCaller(dataRoot, "erechnung");
  await requireDraft(erechnung, number);
  const invoice = await requireInvoiceJson(erechnung, number);
  const seller = sellerFor(store, rangeOfNumber(number).tenant);
  return renderedAnswer(dataRoot, erechnung, invoice, seller);
}

/** Deletes the draft `number`; erechnung frees the number when it is the last. */
export async function deleteInvoice(
  dataRoot: string,
  number: string,
): Promise<void> {
  const erechnung = programCaller(dataRoot, "erechnung");
  await callProgramJson(erechnung, {
    program: "erechnung",
    step: "Rechnung löschen",
    method: "DELETE",
    path: `/invoices/${number}`,
  });
}

/** Marks `number` as sent; the number is then final. */
export async function markInvoiceSent(
  dataRoot: string,
  number: string,
): Promise<void> {
  const erechnung = programCaller(dataRoot, "erechnung");
  await callProgramJson(erechnung, {
    program: "erechnung",
    step: "Als versendet markieren",
    method: "POST",
    path: `/invoices/${number}/sent`,
  });
}

/**
 * Marks the draft `number` as sent for the assistant. A sent invoice is never
 * rendered again, so a draft without a PDF of its last state is refused; the
 * page offers its button only beside a PDF.
 */
export function finishInvoice(dataRoot: string, number: string): Promise<void> {
  return oneAtATime(number, async () => {
    const erechnung = programCaller(dataRoot, "erechnung");
    await requireDraft(erechnung, number);
    const stored = (await callProgramJson(erechnung, {
      program: "erechnung",
      step: "Rechnung lesen",
      method: "GET",
      path: `/invoices/${number}`,
    })) as { pdf?: string };
    if (!stored.pdf)
      throw new InvoiceProblem(
        409,
        `Zur Rechnung ${number} fehlt ein aktuelles PDF. Erst das PDF erzeugen, dann als versendet markieren.`,
      );
    await markInvoiceSent(dataRoot, number);
  });
}

/** The PDF of `number` with the ZUGFeRD XML. */
export async function invoicePdf(
  dataRoot: string,
  number: string,
): Promise<Buffer> {
  const erechnung = programCaller(dataRoot, "erechnung");
  return callProgramBytes(erechnung, {
    program: "erechnung",
    step: "PDF lesen",
    method: "GET",
    path: fileRoute(pdfFile(number)),
  });
}

/** Stores `template` as the next revision of the template of the seller of `tenant` (decision 2). */
export async function uploadTemplate(
  dataRoot: string,
  store: SettingStore,
  tenant: number,
  template: Buffer,
): Promise<void> {
  const seller = sellerFor(store, tenant);
  const odisee = programCaller(dataRoot, "odisee26");
  await callProgram(odisee, {
    program: "odisee26",
    step: "Vorlage speichern",
    method: "POST",
    path: `/template/${encodeURIComponent(seller.template)}`,
    body: template,
    contentType: "application/octet-stream",
  });
}
