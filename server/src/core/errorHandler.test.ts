// id: ADR-0004
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import express from "express";
import type { AddressInfo } from "net";
import type { Server } from "http";
import { apiErrorHandler } from "./errorHandler.ts";
import { UnreadableDataFileError } from "./dataFile.ts";

/**
 * `apiErrorHandler` (new, wired at `server/src/index.ts`) replaces the old
 * global handler that hard-coded 500 for every error. Per the doc comment on
 * `errorHandler.ts` it must now (1) honour `err.status`/`err.statusCode` from
 * Express/body-parser instead of always answering 500, and (2) never echo a
 * 5xx error's raw message back to the client.
 *
 * A tiny, self-contained Express app is built per test (mounting only
 * `express.json`, a couple of routes, and `apiErrorHandler`) rather than
 * booting the real server — `server/src/index.ts` bootstraps a real OrgMe
 * data dir and AI/MCP wiring that has nothing to do with this handler.
 */
async function startErrorHandlerServer(jsonLimit = "10mb") {
  const app = express();
  app.use(express.json({ limit: jsonLimit }));

  app.post("/api/echo", (req, res) => {
    res.json({ ok: true, body: req.body });
  });

  app.get("/api/boom", () => {
    throw new Error("boom");
  });

  app.get("/api/damaged-file", () => {
    throw new UnreadableDataFileError(
      "/home/owner/Documents/OrgMe/settings.json",
      "json",
      new SyntaxError(
        'Unexpected token \']\', ..."Gehalt ACME",]" is not valid JSON',
      ),
    );
  });

  app.use(apiErrorHandler);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

async function errorBody(res: Response): Promise<{ error?: string }> {
  return (await res.json()) as { error?: string };
}

describe("apiErrorHandler (global Express error handler)", () => {
  let server: Server;
  let baseUrl: string;
  let consoleErrorSpy: MockInstance<typeof console.error> | undefined;

  afterEach(() => {
    server?.close();
    consoleErrorSpy?.mockRestore();
    consoleErrorSpy = undefined;
  });

  it("answers 400 with { error } for malformed JSON, and never echoes body-parser's raw parser text (old: hard-coded 500)", async () => {
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    ({ server, baseUrl } = await startErrorHandlerServer());

    const res = await fetch(`${baseUrl}/api/echo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });

    expect(res.status).toBe(400);
    const body = await errorBody(res);
    expect(typeof body.error).toBe("string");
    expect(body.error).not.toContain("Unexpected token");
    expect(body.error).toBe("Ungültiger JSON-Body");
  });

  it("answers 413 for a body over the route's json size limit (old: hard-coded 500)", async () => {
    ({ server, baseUrl } = await startErrorHandlerServer("100b"));

    const bigBody = JSON.stringify({ text: "x".repeat(1000) });
    const res = await fetch(`${baseUrl}/api/echo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: bigBody,
    });

    expect(res.status).toBe(413);
    const body = await errorBody(res);
    expect(body.error).toBe("Anfrage zu groß");
  });

  it("answers 500 with a generic German message for a plain thrown Error, never echoing its message (old: status matched, but the raw message was not sanitized)", async () => {
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    ({ server, baseUrl } = await startErrorHandlerServer());

    const res = await fetch(`${baseUrl}/api/boom`);

    expect(res.status).toBe(500);
    const body = await errorBody(res);
    expect(body.error).toBe("Interner Serverfehler");
    expect(body.error).not.toContain("boom");
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it("sends the curated message of a 5xx that opts in with expose (UnreadableDataFileError), never its cause", async () => {
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    ({ server, baseUrl } = await startErrorHandlerServer());

    const res = await fetch(`${baseUrl}/api/damaged-file`);

    expect(res.status).toBe(500);
    const body = await errorBody(res);
    expect(body.error).toContain("OrgMe/settings.json ist beschädigt");
    // Neither the owner's home directory nor the file content quoted by the
    // parse error reaches the response; both stay in the log.
    expect(body.error).not.toContain("/home/owner");
    expect(body.error).not.toContain("Gehalt ACME");
    expect(consoleErrorSpy).toHaveBeenCalled();
  });
});
