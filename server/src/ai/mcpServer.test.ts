// id: ADR-0024
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { SubsystemTool } from "../subsystems/subsystemTools.ts";

/**
 * Decision 2: `/mcp` lists the invoice tools only beside the tools of
 * erechnung, and says which of them write.
 */

const running = vi.hoisted(() => ({ items: [] as SubsystemTool[] }));

vi.mock("../subsystems/subsystemTools.ts", () => ({
  enabledSubsystemTools: async () => running.items,
  callSubsystemTool: async () => ({ status: 200, text: "done" }),
}));

const listInvoices: SubsystemTool = {
  entry: { name: "erechnung", origin: "https://127.0.0.1:8082" },
  tool: {
    name: "list_invoices",
    description: "Lists the invoices.",
    input: { type: "object", properties: {} },
    method: "GET",
    path: "/invoices",
    kind: "read",
    external: false,
  },
};

let root = "";

interface Hints {
  readOnlyHint: boolean;
  destructiveHint?: boolean;
}

function kindOf(hints: Hints): string {
  if (hints.readOnlyHint) return "read";
  return hints.destructiveHint ? "destructive" : "write";
}

async function invoiceToolsOfMcp(): Promise<Record<string, string>> {
  const { mcpRouter } = await import("./mcpRoutes.ts");
  const server = express()
    .use(express.json())
    .use("/mcp", mcpRouter)
    .listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  const answer = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const body = (await answer.json()) as {
    result: {
      tools: { name: string; annotations: Hints }[];
    };
  };
  server.close();
  return Object.fromEntries(
    body.result.tools
      .filter((t) => t.name.includes("invoice"))
      .map(({ name, annotations }) => [name, kindOf(annotations)]),
  );
}

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-mcp-"));
  const { initStore } = await import("../core/store.ts");
  initStore(root);
});

afterEach(() => {
  running.items = [];
  fs.rmSync(root, { recursive: true, force: true });
});

const makeDocument: SubsystemTool = {
  entry: { name: "odisee26", origin: "https://127.0.0.1:8080/odisee" },
  tool: {
    name: "make_document",
    description: "Makes a document.",
    input: { type: "object", properties: { name: { type: "string" } } },
    method: "POST",
    path: "/template/{name}/documents",
    kind: "write",
    external: false,
  },
};

async function documentFrom(name: string, items: SubsystemTool[]) {
  const { createSubsystemAiTools } = await import("./subsystemAiTools.ts");
  const [tool] = createSubsystemAiTools(root, [
    makeDocument,
    ...items,
  ]) as unknown as { invoke: (args: unknown) => Promise<string> }[];
  return tool.invoke({ name });
}

describe("the document tool of odisee26", () => {
  it("makes no document from the invoice template of a seller while the invoice tools are there", async () => {
    const { getStore } = await import("../core/store.ts");
    getStore().setSetting(
      "invoiceSellers",
      JSON.stringify([
        {
          tenant: 1,
          name: "Muster GmbH",
          address: "Hauptstrasse 1",
          zip: "10115",
          city: "Berlin",
          country: "DE",
          taxId: "12/345/67890",
          iban: "DE89370400440532013000",
          bic: "COBADEFFXXX",
          smallBusiness: true,
          template: "rechnung",
        },
      ]),
    );
    expect(await documentFrom("rechnung", [listInvoices])).toContain(
      "Call create_invoice_draft",
    );
    expect(await documentFrom("brief", [listInvoices])).toBe("done");
    expect(await documentFrom("rechnung", [])).toBe("done");
  });
});

describe("the invoice tools in /mcp", () => {
  it("are there beside the tools of erechnung, and only the sent mark is destructive", async () => {
    running.items = [listInvoices];
    expect(await invoiceToolsOfMcp()).toEqual({
      list_invoice_sellers: "read",
      create_invoice_draft: "write",
      change_invoice_draft: "write",
      mark_invoice_sent: "destructive",
      erechnung_list_invoices: "read",
    });
  });

  it("are not there without them", async () => {
    expect(await invoiceToolsOfMcp()).toEqual({});
  });
});
