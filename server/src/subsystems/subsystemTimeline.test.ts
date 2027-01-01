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
import { itemsOfBody } from "./subsystemTimeline.ts";
import { apiErrorHandler } from "../core/errorHandler.ts";
import type { SubsystemTimelineResult } from "../../../shared/src/subsystems/subsystemTypes.ts";

/**
 * ADR-0025 decision 13 with rule 14 of rbe/orgme-contract: OrgMe asks
 * `GET /timeline?from=&to=` of each started subsystem whose health says
 * `"timeline": true`, with its token, and puts the items together.
 */

const TOKEN = "d".repeat(64);

interface FakeTimeline {
  announces: boolean;
  status?: number;
  body?: unknown;
  queries: string[];
  authorizations: (string | undefined)[];
}

function fakeReelbox(fake: FakeTimeline): express.Express {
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
    const health = { name: "reelbox", version: "1.2.0", contract: 4 };
    res.json(fake.announces ? { ...health, timeline: true } : health);
  });
  app.get("/timeline", (req, res) => {
    fake.queries.push(`${String(req.query.from)}..${String(req.query.to)}`);
    res.status(fake.status ?? 200).json(fake.body);
  });
  return app;
}

function newFake(over: Partial<FakeTimeline> = {}): FakeTimeline {
  return {
    announces: true,
    body: { items: [] },
    queries: [],
    authorizations: [],
    ...over,
  };
}

const ITEM = {
  date: "2026-12-15",
  title: "Talk",
  text: "Youtube/ada/Talk [x].mp4",
  href: "downloads?path=Youtube/ada/Talk%20%5Bx%5D.mp4",
};

describe("itemsOfBody", () => {
  it("names the subsystem of each item and refuses an item outside the mount place or without a day", () => {
    expect(itemsOfBody("reelbox", { items: [ITEM] })).toEqual([
      { subsystem: "reelbox", ...ITEM },
    ]);
    expect(itemsOfBody("reelbox", { items: [{ ...ITEM, href: "/x" }] })).toBe(
      null,
    );
    for (const date of ["heute", "2026-02-30"]) {
      expect(itemsOfBody("reelbox", { items: [{ ...ITEM, date }] })).toBe(null);
    }
    expect(itemsOfBody("reelbox", { hits: [] })).toBe(null);
  });
});

describe("GET /api/subsystems/timeline", () => {
  let dataRoot: string;
  let orgMe: Server;
  let orgMeUrl: string;
  const others: (Server | HttpsServer)[] = [];

  const startReelbox = async (fake: FakeTimeline) => {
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
  const timeline = async (query: string) => {
    const answer = await fetch(`${orgMeUrl}/api/subsystems/timeline?${query}`);
    const body = (await answer.json()) as SubsystemTimelineResult;
    return { status: answer.status, body };
  };

  beforeEach(async () => {
    dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-timeline-"));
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

  it("gives the downloads of reelbox on their day, newest first, with the token", async () => {
    const older = { ...ITEM, date: "2026-12-14", title: "Older" };
    const fake = newFake({ body: { items: [older, ITEM] } });
    await startReelbox(fake);
    const { status, body } = await timeline("from=2026-12-01&to=2026-12-15");
    expect(status).toBe(200);
    expect(body).toEqual({
      items: [
        { subsystem: "reelbox", ...ITEM },
        { subsystem: "reelbox", ...older },
      ],
      problems: [],
    });
    expect(fake.queries).toEqual(["2026-12-01..2026-12-15"]);
    expect(fake.authorizations.every((a) => a === `Bearer ${TOKEN}`)).toBe(
      true,
    );
    expect(JSON.stringify(body)).not.toContain(TOKEN);
  });

  it("does not ask a subsystem whose health has no timeline", async () => {
    const fake = newFake({ announces: false });
    await startReelbox(fake);
    expect((await timeline("from=2026-12-01&to=2026-12-15")).body).toEqual({
      items: [],
      problems: [],
    });
    expect(fake.queries).toEqual([]);
  });

  it("names a subsystem whose timeline answers outside the contract", async () => {
    await startReelbox(newFake({ status: 500, body: { error: "x" } }));
    expect(
      (await timeline("from=2026-12-01&to=2026-12-15")).body.problems,
    ).toEqual([
      {
        subsystem: "reelbox",
        detail: "GET /timeline antwortet mit Status 500.",
      },
    ]);
  });

  it("gives no item and no problem for a listed subsystem that has not started", async () => {
    fs.writeFileSync(
      path.join(dataRoot, "subsystems.json"),
      JSON.stringify({ subsystems: [{ name: "reelbox" }] }),
    );
    expect((await timeline("from=2026-12-01&to=2026-12-15")).body).toEqual({
      items: [],
      problems: [],
    });
  });

  it("answers 400 for a missing or wrong day, or from after to", async () => {
    for (const query of [
      "from=2026-12-01",
      "from=1.12.2026&to=2026-12-15",
      "from=2026-02-30&to=2026-03-01",
      "from=2026-12-15&to=2026-12-01",
    ]) {
      expect((await timeline(query)).status).toBe(400);
    }
  });
});
