// id: ADR-0004
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { accessTokenPath, ensureAccessToken } from "./accessTokens.ts";
import { LINK_LIFETIME_MS, remainingMs } from "./signedCode.ts";
import { signInLink } from "./signInLink.ts";

const NOW = Date.UTC(2026, 0, 2);

let dataRoot: string;

beforeEach(() => {
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-link-"));
});

afterEach(() => fs.rmSync(dataRoot, { recursive: true, force: true }));

describe("the sign-in link", () => {
  it("has a code behind the # that is valid for 10 minutes", () => {
    const link = signInLink(dataRoot, "https://127.0.0.1:8444", NOW);
    const [address, code = ""] = link.split("#sign-in=");
    expect(address).toBe("https://127.0.0.1:8444/");
    const token = ensureAccessToken(dataRoot, "token");
    expect(remainingMs(token, "link", code, NOW)).toBe(LINK_LIFETIME_MS);
    expect(link).not.toContain(token);
  });
});

describe("the token file", () => {
  it("is written once, for the owner only", () => {
    const token = ensureAccessToken(dataRoot, "token");
    expect(ensureAccessToken(dataRoot, "token")).toBe(token);
    const { mode } = fs.statSync(accessTokenPath(dataRoot, "token"));
    expect(mode & 0o777).toBe(0o600);
    expect(ensureAccessToken(dataRoot, "mcp-token")).not.toBe(token);
  });

  it("stops the start when it holds no token, and names the file", () => {
    ensureAccessToken(dataRoot, "token");
    fs.writeFileSync(accessTokenPath(dataRoot, "token"), "secret-text\n");
    const start = () => ensureAccessToken(dataRoot, "token");
    expect(start).toThrow("orgme/token");
    expect(start).not.toThrow("secret-text");
  });
});
