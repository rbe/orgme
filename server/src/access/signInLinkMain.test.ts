// id: ADR-0004
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accessTokenPath, ensureAccessToken } from "./accessTokens.ts";

const argv = process.argv;
let dataRoot: string;
let printed: string;
let refused: string;

beforeEach(() => {
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-print-"));
  vi.stubEnv("ORGME_DATADIR", dataRoot);
  printed = "";
  refused = "";
  vi.spyOn(process.stdout, "write").mockImplementation((text) => {
    printed += String(text);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((text) => {
    refused += String(text);
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.argv = argv;
  process.exitCode = undefined;
  fs.rmSync(dataRoot, { recursive: true, force: true });
});

/** Runs the program as `node sign-in-link.cjs <args>`. */
async function run(...args: string[]): Promise<void> {
  process.argv = ["node", "sign-in-link.cjs", ...args];
  vi.resetModules();
  await import("./signInLinkMain.ts");
}

describe("the program that prints the sign-in link", () => {
  it("prints a link to the given address, on its own line", async () => {
    await run("http://127.0.0.1:8175");
    expect(printed.split("\n")[1]).toMatch(
      /^http:\/\/127\.0\.0\.1:8175\/#sign-in=\d{13}\.[0-9a-f]{64}$/,
    );
    expect(process.exitCode).toBeUndefined();
  });

  it("names a damaged token file and prints no link", async () => {
    ensureAccessToken(dataRoot, "token");
    fs.writeFileSync(accessTokenPath(dataRoot, "token"), "damaged");
    await run();
    expect(printed).toBe("");
    expect(refused).toContain("orgme/token");
    expect(process.exitCode).toBe(1);
  });

  it("shows no text of the runtime for another failure", async () => {
    await run("no-address");
    expect(refused).toContain("ERR_INVALID_URL");
    expect(refused).not.toContain("no-address");
    expect(process.exitCode).toBe(1);
  });
});
