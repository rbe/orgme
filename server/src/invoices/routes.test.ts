// id: ADR-2026-12-19-pr2 ADR-2027-01-01-n4s
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Server as HttpsServer } from "node:https";
import {
  listenHttps,
  writeSubsystemCertificate,
} from "../subsystems/httpsTestServer.ts";
import { apiErrorHandler } from "../core/errorHandler.ts";
import { createInvoicesRouter } from "./routes.ts";
import type { SettingStore } from "./invoiceSellers.ts";
import type { Tool } from "@rbe/orgme-contract";
import {
  createInvoiceTools,
  enabledInvoiceTools,
  INVOICE_WRITE_TOOL_NAMES,
} from "./aiTools.ts";
import type {
  InvoiceJson,
  InvoiceList,
  InvoiceRendered,
} from "../../../shared/src/invoices/invoiceTypes.ts";

/**
 * ADR-2026-12-19-pr2: OrgMe gets the number from rbe/erechnung, writes the
 * invoice JSON there, asks rbe/odisee for the PDF, and lets erechnung add
 * the ZUGFeRD XML. Fake programs stand in for both.
 */

const TOKEN = "a".repeat(64);
const PDF = Buffer.from("%PDF-1.7 visual");

const SELLER = {
  name: "Muster GmbH",
  address: "Hauptstrasse 1",
  zip: "10115",
  city: "Berlin",
  country: "DE",
  contact: "Max Mustermann",
  taxId: "12/345/67890",
  vatId: "DE136695976",
  iban: "DE89370400440532013000",
  bic: "COBADEFFXXX",
  smallBusiness: false,
  template: "rechnung",
};

const DRAFT = {
  tenant: 1,
  range: 1,
  issueDate: "2026-12-19",
  deliveryPeriodStart: "2026-12-01",
  deliveryPeriodEnd: "2026-12-15",
  dueDate: "2027-01-02",
  currency: "EUR",
  buyer: {
    id: "K-1",
    name: "Kunde GmbH",
    address: "Nebenweg 2",
    zip: "20095",
    city: "Hamburg",
    country: "DE",
    contactName: "",
    email: "",
  },
  lines: [
    {
      quantity: 3,
      name: "Beratung",
      description: "Stunden",
      unitPrice: 33.33,
      vatPercent: 19,
    },
    {
      quantity: 1,
      name: "Buch",
      description: "",
      unitPrice: 10.05,
      vatPercent: 7,
    },
  ],
};

interface ErechnungState {
  last: number;
  sent: Set<string>;
  files: Map<string, Buffer>;
  /** The numbers whose JSON is newer than the PDF. */
  changed: Set<string>;
  embeds: unknown[];
}

function withToken(app: express.Express) {
  app.use((req, res, next) => {
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      res.status(401).json({ error: "Token fehlt" });
      return;
    }
    next();
  });
}

function fakeErechnung(state: ErechnungState) {
  const app = express();
  withToken(app);
  app.post("/invoice-numbers", express.json(), (req, res) => {
    state.last += 1;
    const number = `${req.body.tenant}0${req.body.range}${String(state.last).padStart(4, "0")}`;
    res.status(201).json({ number });
  });
  app.get("/invoice-numbers", (_req, res) => {
    const numbers = [];
    for (let i = 1; i <= state.last; i++) {
      const number = `101${String(i).padStart(4, "0")}`;
      if (state.files.has(`invoices/${number}.json`))
        numbers.push({ number, sent: state.sent.has(number) });
    }
    res.json({ numbers });
  });
  app.get("/files", (_req, res) => {
    res.json({
      files: [...state.files.keys()].map((name) => {
        const isNew = state.changed.has(path.basename(name, ".json"));
        return {
          name,
          size: 1,
          modified: `2027-01-01T10:00:0${isNew ? 2 : 1}Z`,
        };
      }),
    });
  });
  app.get("/files/*", (req, res) => {
    const file = state.files.get(req.path.slice("/files/".length));
    if (!file) {
      res.status(404).json({ error: "No such file." });
      return;
    }
    res.type("application/octet-stream").send(file);
  });
  app.put("/files/*", express.raw({ type: () => true }), (req, res) => {
    const name = req.path.slice("/files/".length);
    state.files.set(name, req.body as Buffer);
    if (name.endsWith(".json")) state.changed.add(path.basename(name, ".json"));
    res.status(201).json({ name: req.path, size: (req.body as Buffer).length });
  });
  app.post("/invoices/embed", express.json(), (req, res) => {
    state.embeds.push(req.body);
    state.files.set(req.body.output, Buffer.concat([PDF, Buffer.from(" xml")]));
    state.changed.delete(path.basename(req.body.output, ".pdf"));
    res.json({ output: req.body.output });
  });
  app.get("/invoices/:number", (req, res) => {
    const { number } = req.params;
    const pdf = `invoices/${number}.pdf`;
    const current = state.files.has(pdf) && !state.changed.has(number);
    res.json({ number, ...(current ? { pdf } : {}) });
  });
  app.post("/invoices/:number/sent", (req, res) => {
    state.sent.add(req.params.number);
    res.json({ number: req.params.number, sent: true });
  });
  app.delete("/invoices/:number", (req, res) => {
    if (state.sent.has(req.params.number)) {
      res.status(409).json({ error: "The invoice was sent." });
      return;
    }
    state.files.delete(`invoices/${req.params.number}.json`);
    res.status(204).end();
  });
  return app;
}

function fakeOdisee(
  requests: unknown[],
  templates: Buffer[],
  fail: { now: boolean; template?: boolean },
) {
  const app = express();
  withToken(app);
  app.post("/document/generate", express.json({ limit: "5mb" }), (req, res) => {
    requests.push(req.body);
    if (fail.template) {
      res.status(404).json({ error: "Template 'rechnung' does not exist" });
      return;
    }
    if (fail.now) {
      res.status(503).json({ error: "No office instance is free" });
      return;
    }
    res.type("application/octet-stream").send(PDF);
  });
  app.post("/template/:name", express.raw({ type: () => true }), (req, res) => {
    templates.push(req.body as Buffer);
    res.status(201).json({ name: req.params.name, revision: templates.length });
  });
  return app;
}

describe("/api/invoices", () => {
  let dataRoot: string;
  let orgMe: Server;
  let orgMeUrl: string;
  const programs: HttpsServer[] = [];
  let settings: Map<string, string>;
  let erechnung: ErechnungState;
  let odiseeRequests: unknown[];
  let templates: Buffer[];
  let odiseeFails: { now: boolean; template?: boolean };

  const start = async (name: string, app: express.Express) => {
    const { server, origin, cert } = await listenHttps(app);
    programs.push(server);
    writeSubsystemCertificate(dataRoot, name, cert);
    fs.writeFileSync(path.join(dataRoot, name, "token"), `${TOKEN}\n`, {
      mode: 0o600,
    });
    return { name, url: origin };
  };
  const startPrograms = async (withOdisee = true) => {
    const list = [await start("erechnung", fakeErechnung(erechnung))];
    if (withOdisee)
      list.push(
        await start(
          "odisee",
          fakeOdisee(odiseeRequests, templates, odiseeFails),
        ),
      );
    fs.writeFileSync(
      path.join(dataRoot, "subsystems.json"),
      JSON.stringify({ subsystems: list }),
    );
  };
  const call = async (
    method: string,
    route: string,
    body?: unknown,
    raw?: Buffer,
  ) => {
    const answer = await fetch(`${orgMeUrl}/api/invoices${route}`, {
      method,
      headers: raw
        ? { "content-type": "application/octet-stream" }
        : body === undefined
          ? {}
          : { "content-type": "application/json" },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const text = await answer.text();
    return {
      status: answer.status,
      body: text === "" ? null : (JSON.parse(text) as unknown),
      text,
    };
  };
  const storedInvoice = (number: string) =>
    JSON.parse(
      erechnung.files.get(`invoices/${number}.json`)!.toString("utf8"),
    ) as InvoiceJson;

  beforeEach(async () => {
    settings = new Map();
    erechnung = {
      last: 0,
      sent: new Set(),
      files: new Map(),
      changed: new Set(),
      embeds: [],
    };
    odiseeRequests = [];
    templates = [];
    odiseeFails = { now: false };
    dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-invoices-"));
    const store: SettingStore = {
      get: (key) => settings.get(key),
      set: (key, value) => void settings.set(key, value),
    };
    const app = express();
    app.use("/api/invoices", createInvoicesRouter(dataRoot, store));
    app.use(apiErrorHandler);
    await new Promise<void>((resolve) => {
      orgMe = app.listen(0, "127.0.0.1", () => {
        orgMeUrl = `http://127.0.0.1:${(orgMe.address() as AddressInfo).port}`;
        resolve();
      });
    });
  });

  afterEach(() => {
    orgMe.close();
    for (const s of programs.splice(0)) s.close();
    fs.rmSync(dataRoot, { recursive: true, force: true });
  });

  it("stores one seller for each tenant and refuses a seller without its required fields", async () => {
    expect((await call("PUT", "/sellers/1", SELLER)).status).toBe(200);
    expect(
      (await call("PUT", "/sellers/3", { ...SELLER, name: "Dritte" })).status,
    ).toBe(200);
    expect(
      (await call("PUT", "/sellers/1", { ...SELLER, iban: "" })).status,
    ).toBe(400);
    expect((await call("PUT", "/sellers/0", SELLER)).status).toBe(400);
    expect(
      (await call("PUT", "/sellers/1", { ...SELLER, vatId: "" })).body,
    ).toEqual({
      error:
        "Ohne Kleinunternehmerregelung braucht der Absender eine USt-IdNr. (vatId)",
    });

    const listed = (await call("GET", "/sellers")).body as {
      sellers: { tenant: number; name: string }[];
    };
    expect(listed.sellers.map((s) => [s.tenant, s.name])).toEqual([
      [1, "Muster GmbH"],
      [3, "Dritte"],
    ]);
  });

  describe("the tools of the assistant (decision 8)", () => {
    const run = async (name: string, args: Record<string, unknown> = {}) => {
      const store: SettingStore = {
        get: (key) => settings.get(key),
        set: (key, value) => void settings.set(key, value),
      };
      const found = createInvoiceTools(dataRoot, store).find(
        (t) => t.name === name,
      ) as unknown as { invoke: (a: unknown) => Promise<string> };
      return JSON.parse(await found.invoke(args)) as Record<string, unknown>;
    };

    it("writes a draft with its PDF, then changes only the given fields", async () => {
      await startPrograms();
      await call("PUT", "/sellers/1", SELLER);
      expect(await run("list_invoice_sellers")).toEqual({
        sellers: [{ tenant: 1, name: "Muster GmbH", city: "Berlin" }],
      });

      expect(await run("create_invoice_draft", DRAFT)).toMatchObject({
        number: "1010001",
        state: "draft",
        pdf: "/api/invoices/1010001/pdf",
      });
      const before = storedInvoice("1010001");
      await run("change_invoice_draft", {
        number: "1010001",
        dueDate: "2027-02-01",
        buyer: { city: "Bremen" },
      });

      expect(storedInvoice("1010001")).toEqual({
        ...before,
        dueDate: "2027-02-01",
        buyer: { ...before.buyer, city: "Bremen" },
      });
    });

    it("asks for what only the user knows, and takes no number for it", async () => {
      await startPrograms();
      await call("PUT", "/sellers/1", SELLER);
      const lines = [{ name: "Systemprogrammierung", unitPrice: 16345 }];

      const asked = await run("create_invoice_draft", { lines });

      expect(asked.state).toBe("not created");
      expect(asked.missing).toEqual([
        "name of the buyer",
        "customer number of the buyer",
        "street and house number of the buyer",
        "postcode of the buyer",
        "city of the buyer",
        "first and last day of the service",
      ]);
      expect(erechnung.last).toBe(0);
    });

    it("fills in what OrgMe knows: seller, number range, buyer, dates, and VAT", async () => {
      await startPrograms();
      await call("PUT", "/sellers/1", SELLER);
      await run("create_invoice_draft", DRAFT);

      const created = await run("create_invoice_draft", {
        issueDate: "2026-12-31",
        deliveryPeriodStart: "2026-12-01",
        deliveryPeriodEnd: "2026-12-31",
        buyer: { name: "kunde gmbh", city: "" },
        lines: [{ name: "Systemprogrammierung", unitPrice: 16345 }],
      });

      expect(created).toMatchObject({
        number: "1010002",
        used: {
          seller: "Muster GmbH",
          buyer: DRAFT.buyer,
          vatPercent: [19],
          dueDate: "2027-01-14",
          net: 16345,
          gross: 19450.55,
        },
      });
      expect(storedInvoice("1010002").buyer).toEqual(DRAFT.buyer);
    });

    it("says where to upload a template that Odisee does not have", async () => {
      await startPrograms();
      await call("PUT", "/sellers/1", SELLER);
      odiseeFails.template = true;
      const created = await run("create_invoice_draft", DRAFT);
      expect(created.pdf).toBeNull();
      expect(created.problem).toBe(
        "Odisee hat keine Vorlage „rechnung“. Lade sie in den Einstellungen beim Absender Muster GmbH hoch und erzeuge dann das PDF.",
      );
      expect(created.next).toContain("change_invoice_draft");

      odiseeFails.template = false;
      expect(
        await run("change_invoice_draft", { number: "1010001" }),
      ).toMatchObject({ pdf: "/api/invoices/1010001/pdf" });
    });

    it("keeps both changes that come at the same time", async () => {
      await startPrograms();
      await call("PUT", "/sellers/1", SELLER);
      await run("create_invoice_draft", DRAFT);
      await Promise.all([
        run("change_invoice_draft", {
          number: "1010001",
          dueDate: "2027-02-01",
        }),
        run("change_invoice_draft", {
          number: "1010001",
          buyer: { city: "Bremen" },
        }),
      ]);
      const stored = storedInvoice("1010001");
      expect(stored.dueDate).toBe("2027-02-01");
      expect(stored.buyer.city).toBe("Bremen");
    });

    it("takes no number for a draft that is not complete, and leaves a sent invoice as it is", async () => {
      await startPrograms();
      await call("PUT", "/sellers/1", SELLER);
      expect(
        await run("create_invoice_draft", { ...DRAFT, issueDate: "morgen" }),
      ).toEqual({
        error: "Das Datum issueDate muss die Form JJJJ-MM-TT haben",
      });
      expect(erechnung.last).toBe(0);

      await run("create_invoice_draft", DRAFT);
      await call("POST", "/1010001/sent");
      const changed = await run("change_invoice_draft", {
        number: "1010001",
        dueDate: "2027-02-01",
      });
      expect(changed.error).toContain("ist versendet");
      expect(storedInvoice("1010001").dueDate).toBe("2027-01-02");
    });

    it("marks a draft as sent once, and only with a PDF of its last state", async () => {
      await startPrograms();
      await call("PUT", "/sellers/1", SELLER);
      await run("create_invoice_draft", DRAFT);
      const number = "1010001";
      odiseeFails.now = true;
      await run("change_invoice_draft", { number, dueDate: "2027-02-01" });

      const refused = await run("mark_invoice_sent", { number });
      expect(refused.error).toContain("fehlt ein aktuelles PDF");
      expect(erechnung.sent.size).toBe(0);

      odiseeFails.now = false;
      await run("change_invoice_draft", { number });
      expect(await run("mark_invoice_sent", { number })).toEqual({
        number,
        state: "sent",
      });
      expect([...erechnung.sent]).toEqual([number]);

      const again = await run("mark_invoice_sent", { number });
      expect(again.error).toContain("ist versendet");
      const unknown = await run("mark_invoice_sent", { number: "1010009" });
      expect(unknown.error).toContain("gibt es nicht");
    });

    it("says which step failed when there is no PDF", async () => {
      await startPrograms();
      await call("PUT", "/sellers/1", SELLER);
      odiseeFails.now = true;
      const created = await run("create_invoice_draft", DRAFT);
      expect(created.pdf).toBeNull();
      expect(created.problem).toContain("odisee");
    });

    it("is there only beside the tools of erechnung", () => {
      const beside = (name: "erechnung" | "reelbox") =>
        enabledInvoiceTools(dataRoot, [
          {
            entry: { name, origin: "https://127.0.0.1:1" },
            tool: {} as Tool,
          },
        ]).map((t) => t.name);
      expect(beside("reelbox")).toEqual([]);
      expect(beside("erechnung")).toEqual([
        "list_invoice_sellers",
        ...INVOICE_WRITE_TOOL_NAMES,
      ]);
    });
  });

  it("creates an invoice: number from erechnung, JSON with totals, PDF from odisee, XML from erechnung", async () => {
    await startPrograms();
    await call("PUT", "/sellers/1", SELLER);

    const created = await call("POST", "/", DRAFT);

    expect(created.status).toBe(201);
    expect(created.body as InvoiceRendered).toEqual({
      number: "1010001",
      problem: null,
    });
    const invoice = storedInvoice("1010001");
    const { template: _template, ...sellerFields } = SELLER;
    expect(invoice.seller).toEqual(sellerFields);
    // 3 x 33.33 = 99.99 at 19 %, 10.05 at 7 %: tax 19.00 + 0.70.
    expect(invoice.totals).toEqual({ net: 110.04, tax: 19.7, gross: 129.74 });
    const request = odiseeRequests[0] as {
      request: {
        template: unknown;
        instructions: Record<string, string>[];
        output: unknown;
      };
    };
    expect(request.request.template).toEqual({
      name: "rechnung",
      outputFormat: "pdf",
      revision: "LATEST",
    });
    expect(request.request.output).toEqual({
      format: { type: "pdf", options: [{ name: "pdf-version", value: "3" }] },
    });
    const fields = Object.fromEntries(
      request.request.instructions
        .filter((i) => i.instruction === "userfield")
        .map((i) => [i.name, i.value]),
    );
    expect(fields["invoiceNumber"]).toBe("1010001");
    expect(fields["seller.name"]).toBe("Muster GmbH");
    expect(fields["buyer.city"]).toBe("Hamburg");
    expect(fields["totals.gross"]).toBe("129,74");
    const cells = request.request.instructions
      .filter((i) => i.instruction === "table")
      .map((i) => [i.name, i.coordinate, i.value]);
    expect(cells.slice(0, 6)).toEqual([
      ["lines", "A2", "3"],
      ["lines", "B2", "Beratung"],
      ["lines", "C2", "Stunden"],
      ["lines", "D2", "33,33"],
      ["lines", "E2", "19"],
      ["lines", "F2", "99,99"],
    ]);
    expect(erechnung.files.get("invoices/1010001.odisee.pdf")).toEqual(PDF);
    expect(erechnung.embeds).toEqual([
      {
        json: "invoices/1010001.json",
        pdf: "invoices/1010001.odisee.pdf",
        output: "invoices/1010001.pdf",
      },
    ]);
  });

  it("lists each invoice with its state, and refuses to change, render, or delete a sent one", async () => {
    await startPrograms();
    await call("PUT", "/sellers/1", SELLER);
    await call("POST", "/", DRAFT);
    await call("POST", "/", DRAFT);
    expect((await call("POST", "/1010001/sent")).status).toBe(204);

    const list = (await call("GET", "/")).body as InvoiceList;

    expect(list.invoices.map((r) => [r.number, r.state, r.hasPdf])).toEqual([
      ["1010002", "draft", true],
      ["1010001", "sent", true],
    ]);
    expect(list.invoices[0].invoice?.buyer.name).toBe("Kunde GmbH");
    expect((await call("PUT", "/1010001", DRAFT)).status).toBe(409);
    expect((await call("POST", "/1010001/render")).status).toBe(409);
    expect((await call("DELETE", "/1010001")).status).toBe(409);
    expect((await call("DELETE", "/1010002")).status).toBe(204);
    expect((await call("PUT", "/1010003", DRAFT)).status).toBe(404);
  });

  it("changes a draft and keeps its number, tenant, and range", async () => {
    await startPrograms();
    await call("PUT", "/sellers/1", SELLER);
    await call("POST", "/", DRAFT);

    const changed = await call("PUT", "/1010001", {
      ...DRAFT,
      tenant: 2,
      lines: [
        {
          quantity: 2,
          name: "Neu",
          description: "",
          unitPrice: 50,
          vatPercent: 19,
        },
      ],
    });

    expect(changed.body).toEqual({ number: "1010001", problem: null });
    expect(storedInvoice("1010001").totals).toEqual({
      net: 100,
      tax: 19,
      gross: 119,
    });
    expect(odiseeRequests).toHaveLength(2);
  });

  it("stores a change without a new PDF, and then does not offer the old PDF", async () => {
    await startPrograms();
    await call("PUT", "/sellers/1", SELLER);
    await call("POST", "/", DRAFT);

    const stored = await call("PUT", "/1010001?render=false", {
      ...DRAFT,
      buyer: { ...DRAFT.buyer, city: "Bremen" },
    });

    expect(stored.body).toEqual({ number: "1010001", problem: null });
    expect(storedInvoice("1010001").buyer.city).toBe("Bremen");
    expect(odiseeRequests).toHaveLength(1);
    const hasPdf = async () =>
      ((await call("GET", "/")).body as InvoiceList).invoices[0].hasPdf;
    expect(await hasPdf()).toBe(false);
    expect((await call("POST", "/1010001/sent")).status).toBe(409);
    expect(erechnung.sent.size).toBe(0);

    await call("POST", "/1010001/render");
    expect(await hasPdf()).toBe(true);
    expect((await call("POST", "/1010001/sent")).status).toBe(204);
  });

  it("keeps the draft with its number when odisee fails, and renders it again on request", async () => {
    await startPrograms();
    await call("PUT", "/sellers/1", SELLER);
    odiseeFails.now = true;

    const created = await call("POST", "/", DRAFT);

    expect(created.status).toBe(201);
    expect(created.body).toEqual({
      number: "1010001",
      problem:
        "PDF erzeugen bei odisee ist fehlgeschlagen (Status 503: No office instance is free).",
    });
    expect(erechnung.files.has("invoices/1010001.json")).toBe(true);
    expect(erechnung.files.has("invoices/1010001.pdf")).toBe(false);

    odiseeFails.now = false;
    expect((await call("POST", "/1010001/render")).body).toEqual({
      number: "1010001",
      problem: null,
    });
    const pdf = await fetch(`${orgMeUrl}/api/invoices/1010001/pdf`);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(Buffer.from(await pdf.arrayBuffer()).toString()).toBe(
      "%PDF-1.7 visual xml",
    );
  });

  it("names the program that is not started, and the missing seller", async () => {
    expect((await call("GET", "/")).body).toEqual({
      error: "erechnung steht nicht in subsystems.json.",
    });
    await startPrograms(false);
    expect((await call("POST", "/", DRAFT)).body).toEqual({
      error:
        "Für den Mandanten 1 ist in den Einstellungen kein Absender gespeichert.",
    });
    await call("PUT", "/sellers/1", SELLER);
    const created = await call("POST", "/", DRAFT);
    expect(created.body).toEqual({
      number: "1010001",
      problem: "odisee steht nicht in subsystems.json.",
    });
    expect((await call("GET", "/")).body).toMatchObject({
      invoices: [{ number: "1010001", hasPdf: false }],
    });
  });

  it("refuses a form without buyer fields, lines, or valid dates", async () => {
    await startPrograms();
    await call("PUT", "/sellers/1", SELLER);
    expect((await call("POST", "/", { ...DRAFT, lines: [] })).status).toBe(400);
    expect(
      (
        await call("POST", "/", {
          ...DRAFT,
          buyer: { ...DRAFT.buyer, zip: "" },
        })
      ).body,
    ).toEqual({
      error: "Das Feld zip des Empfängers fehlt",
    });
    expect(
      (await call("POST", "/", { ...DRAFT, dueDate: "2027-02-30" })).status,
    ).toBe(400);
    expect((await call("POST", "/", { ...DRAFT, range: 100 })).status).toBe(
      400,
    );
    expect(erechnung.last).toBe(0);
  });

  it("stores an uploaded template as a new revision in odisee", async () => {
    await startPrograms();
    await call("PUT", "/sellers/1", SELLER);
    const odt = Buffer.from("PK odt bytes");

    expect(
      (await call("PUT", "/sellers/1/template", undefined, odt)).status,
    ).toBe(204);
    expect(
      (await call("PUT", "/sellers/2/template", undefined, odt)).status,
    ).toBe(409);
    expect(templates).toEqual([odt]);
  });
});
