// id: ADR-0007
// id: ADR-0024
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

/**
 * OrgMe as an MCP server (ADR-0007) through the real Express stack: guard,
 * JSON parser, `/mcp` router, and the SDK's own client.
 */

const EXPECTED_TOOLS = [
  "get_entry",
  "get_recent_entries",
  "list_entities",
  "list_events",
  "list_tasks",
  "search_entries",
];

let server: Server;
let url = "";
let root = "";
let store: import("../server/src/core/store.ts").Store;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-mcp-"));
  const { initStore } = await import("../server/src/core/store.ts");
  store = initStore(root);

  const { mcpRouter } = await import("../server/src/ai/mcpRoutes.ts");
  const { localRequestGuard } =
    await import("../server/src/core/localRequestGuard.ts");
  const { apiErrorHandler } =
    await import("../server/src/core/errorHandler.ts");
  const app = express();
  app.use(localRequestGuard);
  app.use(express.json({ limit: "10mb" }));
  app.use("/mcp", mcpRouter);
  app.use(apiErrorHandler);
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
});

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  store.flushPendingSave();
  fs.rmSync(root, { recursive: true, force: true });
});

async function withClient<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

function firstText(result: unknown): string {
  const content = (result as { content: { type: string; text: string }[] })
    .content;
  return content[0].text;
}

describe("MCP endpoint", () => {
  it("lists exactly the assistant tools", async () => {
    const names = await withClient(async (c) =>
      (await c.listTools()).tools.map((t) => t.name).sort(),
    );
    expect(names).toEqual(EXPECTED_TOOLS);
  });

  it("marks the tools of the journal and the calendar read-only", async () => {
    const tools = await withClient(async (c) => (await c.listTools()).tools);
    for (const t of tools)
      expect(t.annotations?.readOnlyHint, t.name).toBe(true);
  });

  it("gives each tool its description and an object input schema", async () => {
    const tools = await withClient(async (c) => (await c.listTools()).tools);
    for (const t of tools) {
      expect(t.description?.length ?? 0).toBeGreaterThan(10);
      expect(t.inputSchema.type).toBe("object");
    }
  });

  it("answers invalid arguments with an error result, not a crash", async () => {
    const result = await withClient((c) =>
      c.callTool({
        name: "list_tasks",
        arguments: { deadlineFrom: 12345 },
      }),
    );
    expect(result.isError).toBe(true);
    // The server still answers afterwards.
    const names = await withClient(async (c) =>
      (await c.listTools()).tools.map((t) => t.name),
    );
    expect(names).toHaveLength(EXPECTED_TOOLS.length);
  });

  it("hides the cause of a failing tool and logs it once", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(store, "searchEntries").mockImplementation(() => {
      throw new Error("BOOM-INTERNAL at /secret/path");
    });
    const result = await withClient((c) =>
      c.callTool({ name: "search_entries", arguments: { query: "x" } }),
    );
    expect(result.isError).toBe(true);
    expect(firstText(result)).not.toContain("BOOM-INTERNAL");
    expect(firstText(result)).not.toContain("at /");
    const logged = spy.mock.calls.filter((c) =>
      String(c[0]).startsWith("[mcp] tool search_entries failed"),
    );
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged[0])).not.toContain('"query"');
    vi.restoreAllMocks();
  });

  it("refuses a foreign Host with the guard's 403", async () => {
    const status = await new Promise<number>((resolve, reject) => {
      const u = new URL(url);
      const req = http.request(
        {
          host: u.hostname,
          port: u.port,
          path: "/mcp",
          method: "POST",
          headers: {
            Host: "evil.example",
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject);
      req.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
    });
    expect(status).toBe(403);
  });

  it("refuses a foreign Origin on POST with 403", async () => {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Origin: "https://evil.example",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(403);
  });

  it("answers GET and DELETE with 405 and a JSON-RPC error", async () => {
    for (const method of ["GET", "DELETE"]) {
      const res = await fetch(url, { method });
      expect(res.status).toBe(405);
      const body = (await res.json()) as { jsonrpc: string; error: unknown };
      expect(body.jsonrpc).toBe("2.0");
      expect(body.error).toBeTruthy();
    }
  });
});
