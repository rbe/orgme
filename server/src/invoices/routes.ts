/**
 * `/api/invoices`: the sellers, the template upload, and the invoices of
 * OrgMe (ADR-2026-12-19-pr2). Only the OrgMe server calls rbe/erechnung and
 * rbe/odisee (ADR-0025 decision 4).
 */

import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import type { InvoiceSellerList } from "../../../shared/src/invoices/invoiceTypes.ts";
import { invoiceDraftOf, isInvoiceNumber } from "./invoiceDraft.ts";
import {
  changeInvoice,
  createInvoice,
  deleteInvoice,
  finishInvoice,
  invoicePdf,
  listInvoices,
  MAX_TEMPLATE_BYTES,
  renderInvoice,
  storeInvoice,
  uploadTemplate,
} from "./invoiceFlow.ts";
import { InvoiceProblem } from "./invoicePrograms.ts";
import {
  isTenant,
  readSellers,
  sellerOf,
  type SettingStore,
  storeSeller,
} from "./invoiceSellers.ts";

type Handler = (req: Request, res: Response) => Promise<void>;

/** Runs `handler` and answers an InvoiceProblem with its status and text. */
function guarded(handler: Handler) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await handler(req, res);
    } catch (e) {
      if (e instanceof InvoiceProblem) {
        res.status(e.status).json({ error: e.message });
        return;
      }
      next(e);
    }
  };
}

function tenantParam(req: Request): number {
  const tenant = Number(req.params.tenant);
  if (!isTenant(tenant))
    throw new InvoiceProblem(
      400,
      "Der Mandant muss eine Ziffer von 1 bis 9 sein",
    );
  return tenant;
}

function numberParam(req: Request): string {
  const number = String(req.params.number);
  if (!isInvoiceNumber(number))
    throw new InvoiceProblem(
      400,
      "Die Rechnungsnummer muss die Form MNNZZZZ haben",
    );
  return number;
}

function draftBody(req: Request) {
  const draft = invoiceDraftOf(req.body);
  if (typeof draft === "string") throw new InvoiceProblem(400, draft);
  return draft;
}

/** The router of `/api/invoices` for the data root `dataRoot` and the settings `store`. */
export function createInvoicesRouter(
  dataRoot: string,
  store: SettingStore,
): express.Router {
  const router = express.Router();
  const json = express.json({ limit: "1mb" });

  router.get(
    "/sellers",
    guarded(async (_req, res) => {
      const body: InvoiceSellerList = { sellers: readSellers(store) };
      res.json(body);
    }),
  );

  router.put(
    "/sellers/:tenant",
    json,
    guarded(async (req, res) => {
      const seller = sellerOf(req.body, tenantParam(req));
      if (typeof seller === "string") throw new InvoiceProblem(400, seller);
      storeSeller(store, seller);
      res.json(seller);
    }),
  );

  router.put(
    "/sellers/:tenant/template",
    express.raw({ type: () => true, limit: MAX_TEMPLATE_BYTES }),
    guarded(async (req, res) => {
      const tenant = tenantParam(req);
      if (!Buffer.isBuffer(req.body) || req.body.length === 0)
        throw new InvoiceProblem(400, "Die Vorlage ist leer");
      await uploadTemplate(dataRoot, store, tenant, req.body);
      res.status(204).end();
    }),
  );

  router.get(
    "/",
    guarded(async (_req, res) => {
      res.json(await listInvoices(dataRoot));
    }),
  );

  router.post(
    "/",
    json,
    guarded(async (req, res) => {
      res
        .status(201)
        .json(await createInvoice(dataRoot, store, draftBody(req)));
    }),
  );

  router.put(
    "/:number",
    json,
    guarded(async (req, res) => {
      const write = req.query.render === "false" ? storeInvoice : changeInvoice;
      res.json(await write(dataRoot, store, numberParam(req), draftBody(req)));
    }),
  );

  router.post(
    "/:number/render",
    guarded(async (req, res) => {
      res.json(await renderInvoice(dataRoot, store, numberParam(req)));
    }),
  );

  router.post(
    "/:number/sent",
    guarded(async (req, res) => {
      await finishInvoice(dataRoot, numberParam(req));
      res.status(204).end();
    }),
  );

  router.delete(
    "/:number",
    guarded(async (req, res) => {
      await deleteInvoice(dataRoot, numberParam(req));
      res.status(204).end();
    }),
  );

  router.get(
    "/:number/pdf",
    guarded(async (req, res) => {
      const number = numberParam(req);
      const pdf = await invoicePdf(dataRoot, number);
      res.type("application/pdf");
      res.setHeader(
        "content-disposition",
        `inline; filename="Rechnung-${number}.pdf"`,
      );
      res.send(pdf);
    }),
  );

  return router;
}
