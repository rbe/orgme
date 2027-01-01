// id: ADR-0004
import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "net";
import type { Server } from "http";

/**
 * The SPA fallback serves `index.html` for every client route, but an unknown
 * `/api/` path must answer a JSON 404 (ORGME-API-404-HTML): a client that
 * mistypes an endpoint otherwise gets `200` and HTML, and fails later on
 * `res.json()` with a message that names nothing.
 */
vi.mock("../../embedded-assets.js", () => ({
  assets: {
    "/index.html": Buffer.from("<!doctype html><title>OrgMe</title>"),
  },
}));

let server: Server | undefined;

afterEach(async () => {
  if (server) await new Promise<void>((r) => server!.close(() => r()));
  server = undefined;
});

async function start() {
  const { applyStaticHandler } = await import("./static.ts");
  const app = express();
  app.get("/api/known", (_req, res) => res.json({ ok: true }));
  applyStaticHandler(app);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

describe("static fallback (ORGME-API-404-HTML)", () => {
  it("answers an unknown /api/ GET with a JSON 404", async () => {
    const base = await start();
    const res = await fetch(`${base}/api/does-not-exist`);
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toMatch(/application\/json/);
    expect(await res.json()).toEqual({ error: expect.any(String) });
  });

  it("answers a search for a login server with a 404, not with the page", async () => {
    const base = await start();
    const res = await fetch(`${base}/.well-known/oauth-protected-resource`);
    expect(res.status).toBe(404);
  });

  it("still serves known API routes and the app for client routes", async () => {
    const base = await start();
    expect(await (await fetch(`${base}/api/known`)).json()).toEqual({
      ok: true,
    });
    const page = await fetch(`${base}/calendar/month`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("<title>OrgMe</title>");
  });
});
