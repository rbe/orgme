// id: ADR-0004
import express from "express";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type HttpsTestServer,
  listenHttps,
} from "../subsystems/httpsTestServer.ts";
import { protectOrgMe } from "./protectOrgMe.ts";
import { signInLink } from "./signInLink.ts";

let dataRoot: string;
let orgMe: HttpsTestServer;

beforeEach(async () => {
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-https-"));
  const app = express();
  protectOrgMe(app, dataRoot);
  orgMe = await listenHttps(app);
});

afterEach(() => {
  orgMe.server.close();
  fs.rmSync(dataRoot, { recursive: true, force: true });
});

function setCookieFor(code: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = https.request(
      `${orgMe.origin}/api/session`,
      {
        method: "POST",
        ca: orgMe.cert,
        headers: { "Content-Type": "application/json" },
      },
      (answer) => {
        answer.resume();
        resolve(answer.headers["set-cookie"]?.[0] ?? "");
      },
    );
    request.on("error", reject);
    request.end(JSON.stringify({ code }));
  });
}

describe("the cookie of the container", () => {
  it("goes only over HTTPS and only to this host", async () => {
    const link = signInLink(dataRoot, orgMe.origin, Date.now());
    const cookie = await setCookieFor(link.split("#sign-in=")[1] ?? "");
    expect(cookie).toMatch(/^__Host-orgme-[0-9a-f]{8}=/);
    expect(cookie).toContain("; Secure");
    expect(cookie).toContain("; Path=/;");
    expect(cookie).not.toContain("Domain");
  });
});

describe("the server", () => {
  it("mounts the sign-in right after the local-request guard, before each router", () => {
    const source = fs.readFileSync(
      path.join(import.meta.dirname, "..", "index.ts"),
      "utf8",
    );
    const mounts = source.match(/^(app\.\w+|protectOrgMe)\(\s*\S+/gm) ?? [];
    expect(mounts.slice(0, 2)).toEqual([
      "app.use(localRequestGuard);",
      "protectOrgMe(app,",
    ]);
    expect(mounts.length).toBeGreaterThan(10);
  });
});
