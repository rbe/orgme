// id: ADR-0004
import { createHash } from "node:crypto";
import fs from "node:fs";
import type http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type HttpsTestServer,
  listenHttps,
} from "../subsystems/httpsTestServer.ts";
import { readAccessToken } from "./accessTokens.ts";
import {
  type FakeLoginService,
  startFakeLoginService,
} from "./fakeLoginService.ts";
import { protectOrgMe } from "./protectOrgMe.ts";

const MINUTE_MS = 60_000;

let dataRoot: string;
let login: FakeLoginService;
let orgMe: HttpsTestServer;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-login-"));
  login = await startFakeLoginService();
  const app = express();
  protectOrgMe(app, dataRoot);
  app.get("/api/settings", (_req, res) => res.json({ ok: true }));
  orgMe = await listenHttps(app);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  orgMe.server.close();
  await login.close();
  fs.rmSync(dataRoot, { recursive: true, force: true });
});

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
}

function get(
  route: string,
  headers: Record<string, string> = {},
  method = "GET",
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const options = { ca: orgMe.cert, headers, method };
    const request = https.request(orgMe.origin + route, options, (answer) => {
      let text = "";
      answer.on("data", (part) => (text += String(part)));
      answer.on("end", () =>
        resolve({
          status: answer.statusCode ?? 0,
          headers: answer.headers,
          text,
        }),
      );
    });
    request.on("error", reject);
    request.end();
  });
}

/** What the browser sends next: the cookies that the answer sets. */
const cookiesOf = ({ headers }: Answer) => ({
  cookie: (headers["set-cookie"] ?? [])
    .map((line) => line.split(";")[0])
    .join("; "),
});

const queryOf = ({ headers }: Answer) =>
  new URL(headers.location ?? "").searchParams;

async function signIn(to = "/today") {
  const start = await get(`/login?to=${encodeURIComponent(to)}`);
  const state = queryOf(start).get("state") ?? "";
  const back = await get(
    `/login/callback?code=${login.code}&state=${state}`,
    cookiesOf(start),
  );
  return { start, back, signedIn: cookiesOf(back) };
}

describe("the sign-in at the login service", () => {
  it("opens the page again that the owner wanted, with a token as a cookie", async () => {
    const { start, back, signedIn } = await signIn("/notes?q=a");
    expect(start.status).toBe(303);
    expect(start.headers.location).toMatch(/^https:\/\/localhost:8453\/auth\?/);
    const query = queryOf(start);
    expect(query.get("client_id")).toBe("orgme");
    expect(query.get("redirect_uri")).toBe(`${orgMe.origin}/login/callback`);
    expect(back.headers.location).toBe("/notes?q=a");
    const [sent] = login.exchanges;
    expect(sent?.redirect_uri).toBe(query.get("redirect_uri"));
    const challenge = createHash("sha256").update(sent?.code_verifier ?? "");
    expect(challenge.digest("base64url")).toBe(query.get("code_challenge"));
    const cookie = back.headers["set-cookie"]?.find((line) =>
      line.includes("the-token"),
    );
    expect(cookie).toMatch(/^__Host-orgme-login-token=the-token; /);
    for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"])
      expect(cookie).toContain(part);
    expect((await get("/api/settings", signedIn)).status).toBe(200);
  });

  it("goes back only to a page of OrgMe", async () => {
    for (const to of [
      "https://example.org",
      "//example.org",
      "/\\example.org",
      "/.//example.org",
      "/.//127.0.0.1//example.org",
      "/%2e//example.org",
      `/${"a".repeat(200)}`,
    ])
      expect((await signIn(to)).back.headers.location).toBe("/");
    expect((await signIn("/login?to=/login")).back.headers.location).toBe("/");
  });

  it("goes from localhost to the address that the login service knows", async () => {
    const port = new URL(orgMe.origin).port;
    const answer = await get("/login?to=/today", { host: `localhost:${port}` });
    expect(answer.headers.location).toBe(`${orgMe.origin}/login?to=%2Ftoday`);
  });

  it("refuses an answer that this browser did not ask for", async () => {
    const start = await get("/login");
    const state = queryOf(start).get("state") ?? "";
    const own = cookiesOf(start);
    const refused = [
      await get(`/login/callback?code=${login.code}&state=${state}`),
      await get(`/login/callback?code=${login.code}&state=other`, own),
      await get(`/login/callback?error=access_denied&state=${state}`, own),
      await get(`/login/callback?code=old&state=${state}`, own),
    ];
    for (const answer of refused) {
      expect(answer.status).toBe(400);
      expect(String(answer.headers["set-cookie"])).not.toContain("the-token");
    }
  });

  it("works in two tabs at the same time", async () => {
    const tabs = [await get("/login?to=/today"), await get("/login?to=/notes")];
    const cookie = tabs.map((tab) => cookiesOf(tab).cookie).join("; ");
    const pages = tabs.map(async (tab) => {
      const state = queryOf(tab).get("state") ?? "";
      const route = `/login/callback?code=${login.code}&state=${state}`;
      return (await get(route, { cookie })).headers.location;
    });
    expect(await Promise.all(pages)).toEqual(["/today", "/notes"]);
  });

  it("keeps only the three newest sign-ins that are not finished", async () => {
    const open = [1, 2, 3, 4, 5, 6].map(
      (n) => `__Host-orgme-login-step-${n}=x`,
    );
    const answer = await get("/login", { cookie: open.join("; ") });
    const cleared = (answer.headers["set-cookie"] ?? [])
      .filter((line) => line.includes("-step-") && line.includes("1970"))
      .map((line) => line.split("=")[0]);
    expect(cleared).toEqual([
      "__Host-orgme-login-step-1",
      "__Host-orgme-login-step-2",
      "__Host-orgme-login-step-3",
      "__Host-orgme-login-step-4",
    ]);
  });

  it("has no sign-in link of OrgMe", async () => {
    expect((await get("/api/session", {}, "POST")).status).toBe(404);
  });
});

describe("a request to OrgMe", () => {
  it("needs the token of the browser, or the token file for a script", async () => {
    expect((await get("/api/settings")).status).toBe(401);
    const wrong = { cookie: "__Host-orgme-login-token=other" };
    expect((await get("/api/settings", wrong)).status).toBe(401);
    const script = {
      authorization: `Bearer ${readAccessToken(dataRoot, "token")}`,
    };
    expect((await get("/api/settings", script)).status).toBe(200);
  });

  it("opens /mcp only with the token file for MCP", async () => {
    const { signedIn } = await signIn();
    expect((await get("/mcp", signedIn)).status).toBe(401);
    const authorization = `Bearer ${readAccessToken(dataRoot, "mcp-token")}`;
    expect((await get("/mcp", { authorization })).status).toBe(404);
  });

  it("keeps the sign-in when the token file for scripts is deleted", async () => {
    const { signedIn } = await signIn();
    fs.rmSync(path.join(dataRoot, "orgme", "token"));
    expect((await get("/api/settings", signedIn)).status).toBe(200);
  });

  it("is refused at most a minute after the sign-out, and asks once a minute", async () => {
    const { signedIn } = await signIn();
    await Promise.all([1, 2, 3].map(() => get("/api/settings", signedIn)));
    expect(login.questions).toBe(1);
    login.active = false;
    vi.setSystemTime(Date.now() + MINUTE_MS);
    expect((await get("/api/settings", signedIn)).status).toBe(401);
  });

  it("is refused with a reason while the login service is silent", async () => {
    const { signedIn } = await signIn();
    expect((await get("/api/settings", signedIn)).status).toBe(200);
    await login.stop();
    vi.setSystemTime(Date.now() + MINUTE_MS);
    const answer = await get("/api/settings", signedIn);
    expect(answer.status).toBe(503);
    expect(answer.text).toContain("Der Anmeldedienst antwortet nicht.");
    vi.mocked(console.error).mockClear();
    expect((await get("/login")).status).toBe(503);
    expect(console.error).toHaveBeenCalledOnce();
    expect(vi.mocked(console.error).mock.calls.join()).not.toContain(
      "the-token",
    );
  });
});

describe("the session of the page", () => {
  const session = async (headers = {}): Promise<unknown> =>
    JSON.parse((await get("/api/session", headers)).text);
  const address = "https://localhost:8453";

  it("names the login service, and whether it answers", async () => {
    expect(await session()).toEqual({
      signedIn: false,
      login: { address, answers: true },
    });
    const { signedIn } = await signIn();
    expect(await session(signedIn)).toEqual({
      signedIn: true,
      login: { address, answers: true },
    });
    await login.stop();
    vi.setSystemTime(Date.now() + MINUTE_MS);
    expect(await session(signedIn)).toEqual({
      signedIn: false,
      login: { address, answers: false },
    });
  });
});
