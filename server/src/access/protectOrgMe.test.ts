// id: ADR-0004
// id: ADR-0024
import express from "express";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accessTokenPath, readAccessToken } from "./accessTokens.ts";
import { protectOrgMe } from "./protectOrgMe.ts";
import { SESSION_LIFETIME_MS, signCode, tokenLabel } from "./signedCode.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

let dataRoot: string;
let server: http.Server;
let base: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-access-"));
  const app = express();
  protectOrgMe(app, dataRoot);
  app.all("/api/settings", (_req, res) => res.json({ ok: true }));
  app.post("/mcp", (_req, res) => res.json({ ok: true }));
  app.get("/today", (_req, res) => res.send("page"));
  server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  vi.useRealTimers();
  server.close();
  fs.rmSync(dataRoot, { recursive: true, force: true });
});

const secret = (name: "token" | "mcp-token") =>
  readAccessToken(dataRoot, name) ?? "";

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

function postCode(code: unknown): Promise<Response> {
  return fetch(`${base}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
}

/** The `name=value` of the cookie that the answer sets, or `""`. */
const cookieOf = (answer: Response) =>
  (answer.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

async function signIn(): Promise<string> {
  return cookieOf(
    await postCode(signCode(secret("token"), "link", Date.now())),
  );
}

const settings = (headers: Record<string, string> = {}) =>
  fetch(`${base}/api/settings`, { headers });

const mcp = (headers: Record<string, string> = {}) =>
  fetch(`${base}/mcp`, { method: "POST", headers });

describe("a caller without a secret", () => {
  it("gets a 401 in the error form of /api", async () => {
    for (const url of ["/api/settings", "/API/settings", "/api/unknown"]) {
      const answer = await fetch(base + url);
      expect(answer.status).toBe(401);
      expect(answer.headers.get("www-authenticate")).toBe("Bearer");
      expect(await answer.json()).toEqual({ error: expect.any(String) });
    }
  });

  it("gets a 401 as a JSON-RPC error from /mcp", async () => {
    const answer = await mcp();
    expect(answer.status).toBe(401);
    expect(await answer.json()).toMatchObject({ jsonrpc: "2.0", id: null });
  });

  it("gets the page and learns that it is not signed in", async () => {
    expect((await fetch(`${base}/today`)).status).toBe(200);
    const answer = await fetch(`${base}/api/session`);
    expect(await answer.json()).toEqual({ signedIn: false });
  });
});

describe("the two tokens", () => {
  it("open only their own part of OrgMe", async () => {
    expect((await settings(bearer(secret("token")))).status).toBe(200);
    expect((await mcp(bearer(secret("mcp-token")))).status).toBe(200);
    expect((await settings(bearer(secret("mcp-token")))).status).toBe(401);
    expect((await mcp(bearer(secret("token")))).status).toBe(401);
  });

  it("do not include the cookie of the browser for /mcp", async () => {
    expect((await mcp({ Cookie: await signIn() })).status).toBe(401);
  });

  it.each([
    ["an empty file", ""],
    ["a short text", "abc"],
  ])("%s opens nothing and signs nothing", async (_label, content) => {
    fs.writeFileSync(accessTokenPath(dataRoot, "token"), content);
    const code = signCode(content, "session", Date.now());
    const cookie = `orgme-dev-${tokenLabel(content)}=${code}`;
    expect((await settings({ cookie })).status).toBe(401);
    expect((await settings(bearer(content))).status).toBe(401);
  });
});

describe("a sign-in link", () => {
  it("signs the browser in with a cookie that no script can read", async () => {
    const answer = await postCode(
      signCode(secret("token"), "link", Date.now()),
    );
    expect(answer.status).toBe(201);
    const header = answer.headers.get("set-cookie") ?? "";
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Strict");
    const cookie = cookieOf(answer);
    expect((await settings({ Cookie: `other=1; ${cookie}` })).status).toBe(200);
  });

  it("ends after 10 minutes", async () => {
    const code = signCode(secret("token"), "link", Date.now());
    vi.setSystemTime(Date.now() + 10 * 60 * 1000);
    const answer = await postCode(code);
    expect(answer.status).toBe(401);
    expect(answer.headers.get("set-cookie")).toBeNull();
  });

  it("refuses a changed expiry, another secret, and the code of a cookie", async () => {
    const code = signCode(secret("token"), "link", Date.now());
    const later = String(Date.now() + DAY_MS) + code.slice(13);
    const foreign = signCode("0".repeat(64), "link", Date.now());
    const session = signCode(secret("token"), "session", Date.now());
    for (const wrong of [later, foreign, session, "", "x"]) {
      expect((await postCode(wrong)).status).toBe(401);
    }
  });

  it("answers 400 to a body without a code", async () => {
    expect((await postCode(undefined)).status).toBe(400);
    expect((await postCode(5)).status).toBe(400);
  });
});

describe("a signed-in browser", () => {
  it("is signed out 90 days after its last use", async () => {
    const cookie = await signIn();
    vi.setSystemTime(Date.now() + SESSION_LIFETIME_MS);
    expect((await settings({ Cookie: cookie })).status).toBe(401);
  });

  it("gets a new cookie when the old one is older than a day", async () => {
    const first = await signIn();
    expect(cookieOf(await settings({ Cookie: first }))).toBe("");
    vi.setSystemTime(Date.now() + 2 * DAY_MS);
    const second = cookieOf(await settings({ Cookie: first }));
    expect(second).not.toBe("");
    vi.setSystemTime(Date.now() + SESSION_LIFETIME_MS - DAY_MS);
    expect((await settings({ Cookie: first })).status).toBe(401);
    expect((await settings({ Cookie: second })).status).toBe(200);
  });

  it("is signed out at once when the token file is deleted", async () => {
    const cookie = await signIn();
    fs.rmSync(accessTokenPath(dataRoot, "token"));
    expect((await settings({ Cookie: cookie })).status).toBe(401);
  });
});
