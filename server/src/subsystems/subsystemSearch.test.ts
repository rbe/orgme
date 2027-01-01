// id: ADR-0025
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Server as HttpsServer } from "node:https";
import { listenHttps, writeSubsystemCertificate } from "./httpsTestServer.ts";
import { createSubsystemsRouter } from "./routes.ts";
import { isRelativeHref } from "./subsystemAsk.ts";
import { hitsOfBody } from "./subsystemSearch.ts";
import { apiErrorHandler } from "../core/errorHandler.ts";
import type { SubsystemSearchResult } from "../../../shared/src/subsystems/subsystemTypes.ts";

/**
 * Slice 8 of P-4 with rule 13 of rbe/orgme-contract: OrgMe asks
 * `GET /search?q=` of each started subsystem whose health says
 * `"search": true`, with its token, and puts the hits together.
 */

const TOKEN = "c".repeat(64);

interface FakeSearch {
  announces: boolean;
  status?: number;
  body?: unknown;
  queries: string[];
  authorizations: (string | undefined)[];
}

function fakeReelbox(fake: FakeSearch): express.Express {
  const app = express();
  app.use((req, res, next) => {
    fake.authorizations.push(req.headers.authorization);
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      res.status(401).json({ error: "Token fehlt", code: "unauthorized" });
      return;
    }
    next();
  });
  app.get("/health", (_req, res) => {
    const health = { name: "reelbox", version: "1.1.0", contract: 4 };
    res.json(fake.announces ? { ...health, search: true } : health);
  });
  app.get("/search", (req, res) => {
    fake.queries.push(String(req.query.q));
    res.status(fake.status ?? 200).json(fake.body);
  });
  return app;
}

function newFake(over: Partial<FakeSearch> = {}): FakeSearch {
  return {
    announces: true,
    body: { hits: [] },
    queries: [],
    authorizations: [],
    ...over,
  };
}

describe("isRelativeHref", () => {
  it("accepts a path below the mount place and refuses every other address", () => {
    expect(isRelativeHref("transcripts?path=a/b.mp4")).toBe(true);
    expect(isRelativeHref("transcripts?path=../x")).toBe(true);
    expect(isRelativeHref("")).toBe(false);
    expect(isRelativeHref("/api/settings")).toBe(false);
    expect(isRelativeHref("//evil.example/")).toBe(false);
    expect(isRelativeHref("https://evil.example/")).toBe(false);
    expect(isRelativeHref("javascript:alert(1)")).toBe(false);
    expect(isRelativeHref("../dashboard")).toBe(false);
  });
});

describe("hitsOfBody", () => {
  it("keeps at most 20 hits and names the subsystem of each", () => {
    const hits = Array.from({ length: 25 }, (_, i) => ({
      title: `t${i}`,
      text: "x",
      href: `transcripts?path=${i}`,
    }));
    const found = hitsOfBody("reelbox", { hits });
    expect(found).toHaveLength(20);
    expect(found?.[0]).toEqual({
      subsystem: "reelbox",
      title: "t0",
      text: "x",
      href: "transcripts?path=0",
    });
  });

  it("refuses a body without hits or with a hit outside the mount place", () => {
    expect(hitsOfBody("reelbox", null)).toBeNull();
    expect(hitsOfBody("reelbox", { hits: "no" })).toBeNull();
    expect(
      hitsOfBody("reelbox", {
        hits: [{ title: "a", text: "b", href: "https://evil.example/" }],
      }),
    ).toBeNull();
  });
});

describe("GET /api/subsystems/search", () => {
  let dataRoot: string;
  let orgMe: Server;
  let orgMeUrl: string;
  const others: (Server | HttpsServer)[] = [];

  const startReelbox = async (fake: FakeSearch) => {
    const { server, origin, cert } = await listenHttps(fakeReelbox(fake));
    others.push(server);
    writeSubsystemCertificate(dataRoot, "reelbox", cert);
    fs.writeFileSync(path.join(dataRoot, "reelbox", "token"), `${TOKEN}\n`, {
      mode: 0o600,
    });
    fs.writeFileSync(
      path.join(dataRoot, "subsystems.json"),
      JSON.stringify({ subsystems: [{ name: "reelbox", url: origin }] }),
    );
  };
  const search = async (q: string) => {
    const answer = await fetch(
      `${orgMeUrl}/api/subsystems/search?q=${encodeURIComponent(q)}`,
    );
    const body = (await answer.json()) as SubsystemSearchResult;
    return { status: answer.status, body };
  };

  beforeEach(async () => {
    dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-search-"));
    const app = express();
    app.use("/api/subsystems", createSubsystemsRouter(dataRoot));
    app.use(apiErrorHandler);
    await new Promise<void>((resolve) => {
      orgMe = app.listen(0, "127.0.0.1", () => {
        const { port } = orgMe.address() as AddressInfo;
        orgMeUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterEach(() => {
    orgMe.close();
    for (const s of others.splice(0)) s.close();
    fs.rmSync(dataRoot, { recursive: true, force: true });
  });

  it("finds a transcript of reelbox with the token of its token file", async () => {
    const hit = {
      title: "instagram/reel-1.txt",
      text: "im Garten",
      href: "transcripts?path=instagram/reel-1.mp4",
    };
    const fake = newFake({ body: { hits: [hit] } });
    await startReelbox(fake);
    const { status, body } = await search("Garten Beet");
    expect(status).toBe(200);
    expect(body).toEqual({
      hits: [{ subsystem: "reelbox", ...hit }],
      problems: [],
    });
    expect(fake.queries).toEqual(["Garten Beet"]);
    expect(fake.authorizations.every((a) => a === `Bearer ${TOKEN}`)).toBe(
      true,
    );
    expect(JSON.stringify(body)).not.toContain(TOKEN);
  });

  it("does not ask a subsystem whose health has no search", async () => {
    const fake = newFake({ announces: false });
    await startReelbox(fake);
    expect((await search("Garten")).body).toEqual({ hits: [], problems: [] });
    expect(fake.queries).toEqual([]);
  });

  it("names a subsystem whose search answers outside the contract", async () => {
    await startReelbox(newFake({ status: 500, body: { error: "x" } }));
    expect((await search("Garten")).body).toEqual({
      hits: [],
      problems: [
        {
          subsystem: "reelbox",
          detail: "GET /search antwortet mit Status 500.",
        },
      ],
    });
  });

  it("names a subsystem whose search body is not the shape of the contract", async () => {
    await startReelbox(newFake({ body: { results: [] } }));
    expect((await search("Garten")).body.problems).toEqual([
      {
        subsystem: "reelbox",
        detail: "GET /search antwortet nicht im Format des Vertrags.",
      },
    ]);
  });

  it("gives no hit and no problem for a listed subsystem that has not started", async () => {
    fs.writeFileSync(
      path.join(dataRoot, "subsystems.json"),
      JSON.stringify({ subsystems: [{ name: "reelbox" }] }),
    );
    expect((await search("Garten")).body).toEqual({ hits: [], problems: [] });
  });

  it("answers 400 without a search text", async () => {
    const { status, body } = await search("  ");
    expect(status).toBe(400);
    expect(body).toEqual({ error: "Der Suchtext q fehlt" });
  });
});
