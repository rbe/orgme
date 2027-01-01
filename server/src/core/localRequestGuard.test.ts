// id: ADR-0004
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import express from "express";
import http from "http";
import type { AddressInfo } from "net";
import type { Server } from "http";
import {
  FOREIGN_HOST_ERROR,
  FOREIGN_ORIGIN_ERROR,
  localRequestGuard,
} from "./localRequestGuard.ts";

/**
 * `localRequestGuard` (ORGME-DNS-REBIND, ADR-0004 decision 9).
 *
 * Before it, two requests carrying `Host: rebind.attacker.example` — the shape
 * a DNS-rebinding page sends — could store an MCP "server" command through
 * `POST /api/settings` and start it through `POST /api/ai/agent`; the server
 * checked neither `Host` nor `Origin`.
 *
 * Requests go through `node:http` rather than `fetch` so the test controls the
 * `Host` header byte for byte (and can omit it). Each case also checks that
 * the route's side effect did not happen, not only the status code.
 */

interface Sent {
  status: number;
  body: { error?: string; ok?: boolean };
}

function send(
  port: number,
  opts: {
    method?: string;
    path?: string;
    host?: string | null;
    origin?: string;
  },
): Promise<Sent> {
  const headers: Record<string, string> = {};
  if (opts.host) headers.host = opts.host;
  if (opts.origin !== undefined) headers.origin = opts.origin;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method: opts.method ?? "GET",
        path: opts.path ?? "/api/state",
        headers,
        // `host: null` sends no Host header at all.
        setHost: opts.host === undefined,
      },
      (res) => {
        let raw = "";
        res.on("data", (c: Buffer) => (raw += c.toString()));
        res.on("end", () => {
          let body: Sent["body"] = {};
          try {
            body = JSON.parse(raw) as Sent["body"];
          } catch {
            // Node's own 400 for a missing Host has no JSON body.
          }
          resolve({ status: res.statusCode ?? 0, body });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("localRequestGuard", () => {
  let server: Server;
  let port: number;
  let writes: number;
  let warnSpy: MockInstance<typeof console.warn>;

  beforeEach(async () => {
    writes = 0;
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const app = express();
    app.use(localRequestGuard);
    app.get("/api/state", (_req, res) => res.json({ ok: true }));
    app.post("/api/state", (_req, res) => {
      writes++;
      res.json({ ok: true });
    });
    server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    port = (server.address() as AddressInfo).port;
  });

  afterEach(() => {
    server.close();
    warnSpy.mockRestore();
  });

  it.each([
    ["localhost with the API port", () => `localhost:${port}`],
    ["127.0.0.1", () => `127.0.0.1:${port}`],
    ["https://127.0.0.1 (no port in Host)", () => "127.0.0.1"],
    ["[::1]", () => `[::1]:${port}`],
    // The Vite dev server proxies /api with the browser's own Host header.
    ["the Vite dev server's host, any case", () => "LocalHost:8175"],
  ])("answers a request addressed to %s", async (_label, host) => {
    const res = await send(port, { host: host() });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it.each([
    ["a rebinding page's host name", "rebind.attacker.example:8765"],
    ["0.0.0.0", "0.0.0.0:8765"],
    ["a userinfo trick naming another host", "localhost@evil.example"],
    ["a look-alike subdomain", "127.0.0.1.nip.io:8765"],
  ])("refuses %s with 403 before any route runs", async (_label, host) => {
    const get = await send(port, { host });
    expect(get.status).toBe(403);
    expect(get.body.error).toBe(FOREIGN_HOST_ERROR);
    // The same text serves the dev server (http, port 8765) and the container
    // (https://127.0.0.1), so it names no scheme or port (ORGME-GUARD-COPY-PORT).
    expect(get.body.error).not.toMatch(/https?:|:\d+/);

    const post = await send(port, { method: "POST", host });
    expect(post.status).toBe(403);
    expect(writes).toBe(0);
  });

  it("refuses a request that carries no Host header at all", async () => {
    // Node itself may answer 400 first (`requireHostHeader`); either way the
    // request is refused and no route runs.
    const res = await send(port, { method: "POST", host: null });
    expect([400, 403]).toContain(res.status);
    expect(writes).toBe(0);
  });

  it("refuses a state-changing request from a foreign origin, even with a local Host", async () => {
    // A cross-site form post: the browser addresses 127.0.0.1 directly, so the
    // Host is local — only the Origin tells the page apart.
    const res = await send(port, {
      method: "POST",
      host: `127.0.0.1:${port}`,
      origin: "https://evil.example",
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe(FOREIGN_ORIGIN_ERROR);
    expect(writes).toBe(0);
  });

  it("refuses the opaque `null` origin (sandboxed frames, file:// pages)", async () => {
    const res = await send(port, {
      method: "POST",
      host: `localhost:${port}`,
      origin: "null",
    });
    expect(res.status).toBe(403);
    expect(writes).toBe(0);
  });

  it.each([
    ["the page of the API port", "localhost:8765", "http://localhost:8765"],
    ["the Vite page", "localhost:8175", "http://localhost:8175"],
    ["the container page", "127.0.0.1:8444", "https://127.0.0.1:8444"],
    ["a page on the port of its scheme", "127.0.0.1", "https://127.0.0.1"],
    ["a client that sends no Origin", "localhost:8765", undefined],
  ])("accepts a write from %s", async (_label, host, origin) => {
    const res = await send(port, { method: "POST", host, origin });
    expect(res.status).toBe(200);
    expect(writes).toBe(1);
  });

  it.each([
    ["another port of this machine", "https://127.0.0.1:9443"],
    ["another name of this machine", "https://localhost:8444"],
  ])("refuses a write from %s", async (_label, origin) => {
    const host = "127.0.0.1:8444";
    const res = await send(port, { method: "POST", host, origin });
    expect(res.status).toBe(403);
    expect(writes).toBe(0);
  });

  it("does not origin-check safe methods: a cross-site GET cannot read the answer and changes nothing", async () => {
    const res = await send(port, {
      host: `localhost:${port}`,
      origin: "https://evil.example",
    });
    expect(res.status).toBe(200);
  });

  it("logs each refusal without letting the header forge log lines", async () => {
    await send(port, { host: "evil.example" });
    const line = String(warnSpy.mock.calls[0]?.[0]);
    expect(line).toContain("403 GET /api/state");
    expect(line).toContain('"evil.example"');
  });
});
