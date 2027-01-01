// id: ADR-0025
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Server as HttpsServer } from "node:https";
import { listenHttps, writeSubsystemCertificate } from "./httpsTestServer.ts";
import { createSubsystemsRouter, sendRequestOf } from "./routes.ts";
import { exportRecordOf } from "./subsystemSend.ts";
import { apiErrorHandler } from "../core/errorHandler.ts";
import type { SubsystemSendResult } from "../../../shared/src/subsystems/subsystemTypes.ts";

/**
 * ADR-0025 decision 14 with rules 15 and 16 of rbe/orgme-contract: on a
 * button, OrgMe asks `GET /export` of the source, announces the record at the
 * target, streams each file with its Content-Length, and ends the import.
 */

const TOKEN = "e".repeat(64);
const VIDEO = Buffer.alloc(3 * 1024 * 1024, 7);
/** The size that `GET /export` names for the video; a test changes it. */
let videoSize = VIDEO.length;
const TRANSCRIPT = Buffer.from("Ein Satz.");
const ORIGIN = {
  url: "https://video.test/watch?v=x",
  author: "Clara Beispiel",
  published: "2026-12-01",
};

interface Received {
  announced: unknown[];
  files: Record<
    string,
    { bytes: Buffer; length: string | undefined; chunked: boolean }
  >;
  done: number;
  authorizations: (string | undefined)[];
}

function withToken(app: express.Express, seen: (string | undefined)[]) {
  app.use((req, res, next) => {
    seen.push(req.headers.authorization);
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      res.status(401).json({ error: "Token fehlt" });
      return;
    }
    next();
  });
}

function fakeReelbox(exports: boolean, seen: (string | undefined)[]) {
  const app = express();
  withToken(app, seen);
  app.get("/health", (_req, res) => {
    const health = { name: "reelbox", version: "1.3.0", contract: 4 };
    res.json(exports ? { ...health, export: true } : health);
  });
  app.get("/export", (req, res) => {
    if (req.query.path !== "a/Talk [x].mp4") {
      res.status(404).json({ error: "No such file." });
      return;
    }
    res.json({
      title: "Talk",
      origin: ORIGIN,
      files: [
        {
          name: "Talk [x].mp4",
          href: "/media/file?path=v",
          size: videoSize,
        },
        {
          name: "Talk [x].txt",
          href: "/media/file?path=t",
          size: TRANSCRIPT.length,
          transcriptOf: "Talk [x].mp4",
        },
      ],
    });
  });
  app.get("/media/file", (req, res) => {
    res.type("application/octet-stream");
    res.send(req.query.path === "v" ? VIDEO : TRANSCRIPT);
  });
  return app;
}

function fakeEmailtodisk(imports: boolean, got: Received) {
  const app = express();
  withToken(app, got.authorizations);
  app.get("/health", (_req, res) => {
    const health = { name: "emailtodisk", version: "0.5.0", contract: 4 };
    res.json(imports ? { ...health, import: true } : health);
  });
  app.post("/import", express.json(), (req, res) => {
    got.announced.push(req.body);
    res.status(201).json({ id: "f".repeat(32) });
  });
  app.put("/import/:id/files/:name", (req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (chunk: Buffer) => parts.push(chunk));
    req.on("end", () => {
      got.files[req.params.name] = {
        bytes: Buffer.concat(parts),
        length: req.headers["content-length"],
        chunked: req.headers["transfer-encoding"] !== undefined,
      };
      res.status(204).end();
    });
  });
  app.post("/import/:id/done", (_req, res) => {
    got.done += 1;
    res.json({ title: "Talk", href: "unit?path=files%2Freelbox%2Fx" });
  });
  return app;
}

describe("exportRecordOf and sendRequestOf", () => {
  it("refuse a file name with a folder, an href to another host, and a wrong body", () => {
    const file = { name: "a.mp4", href: "/media/file?path=a", size: 1 };
    expect(exportRecordOf({ title: "a", files: [file] })).toEqual({
      title: "a",
      files: [file],
    });
    for (const bad of [
      { ...file, name: "x/a.mp4" },
      { ...file, name: ".a" },
      { ...file, href: "//evil.test/a" },
      { ...file, href: "https://evil.test/a" },
      { ...file, size: -1 },
      { ...file, transcriptOf: 7 },
    ]) {
      expect(exportRecordOf({ title: "a", files: [bad] })).toBe(null);
    }
    expect(exportRecordOf({ title: "a", files: [] })).toBe(null);
    for (const origin of [null, "x", { url: 7 }]) {
      expect(exportRecordOf({ title: "a", origin, files: [file] })).toBe(null);
    }
    expect(sendRequestOf({ from: "a", to: "a", paths: ["x"] })).toMatch(/from/);
    expect(sendRequestOf({ from: "a", to: "b", paths: [] })).toMatch(/paths/);
    expect(sendRequestOf({ from: "a", to: "b", paths: ["x"] })).toEqual({
      from: "a",
      to: "b",
      paths: ["x"],
    });
  });
});

describe("POST /api/subsystems/send", () => {
  let dataRoot: string;
  let orgMe: Server;
  let orgMeUrl: string;
  const others: (Server | HttpsServer)[] = [];
  let got: Received;
  let reelboxSeen: (string | undefined)[];

  const start = async (name: string, app: express.Express) => {
    const { server, origin, cert } = await listenHttps(app);
    others.push(server);
    writeSubsystemCertificate(dataRoot, name, cert);
    fs.writeFileSync(path.join(dataRoot, name, "token"), `${TOKEN}\n`, {
      mode: 0o600,
    });
    return { name, url: origin };
  };
  const startBoth = async (exports = true, imports = true) => {
    const list = [
      await start("reelbox", fakeReelbox(exports, reelboxSeen)),
      await start("emailtodisk", fakeEmailtodisk(imports, got)),
    ];
    fs.writeFileSync(
      path.join(dataRoot, "subsystems.json"),
      JSON.stringify({ subsystems: list }),
    );
  };
  const send = async (body: unknown) => {
    const answer = await fetch(`${orgMeUrl}/api/subsystems/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: answer.status, body: (await answer.json()) as unknown };
  };

  beforeEach(async () => {
    got = { announced: [], files: {}, done: 0, authorizations: [] };
    reelboxSeen = [];
    videoSize = VIDEO.length;
    dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-send-"));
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

  it("copies each file of the record with its Content-Length, passes on its origin and transcript, and ends the import", async () => {
    await startBoth();
    const { status, body } = await send({
      from: "reelbox",
      to: "emailtodisk",
      paths: ["a/Talk [x].mp4"],
    });
    expect(status).toBe(200);
    expect(body as SubsystemSendResult).toEqual({
      sent: [
        {
          path: "a/Talk [x].mp4",
          title: "Talk",
          href: "unit?path=files%2Freelbox%2Fx",
        },
      ],
      problems: [],
    });
    expect(got.announced).toEqual([
      {
        source: "reelbox",
        title: "Talk",
        origin: ORIGIN,
        files: [
          { name: "Talk [x].mp4", size: VIDEO.length },
          {
            name: "Talk [x].txt",
            size: TRANSCRIPT.length,
            transcriptOf: "Talk [x].mp4",
          },
        ],
      },
    ]);
    const video = got.files["Talk [x].mp4"];
    expect(video.bytes.equals(VIDEO)).toBe(true);
    expect(video.length).toBe(String(VIDEO.length));
    expect(video.chunked).toBe(false);
    expect(got.files["Talk [x].txt"].bytes.equals(TRANSCRIPT)).toBe(true);
    expect(got.done).toBe(1);
    const seen = [...got.authorizations, ...reelboxSeen];
    expect(seen.every((a) => a === `Bearer ${TOKEN}`)).toBe(true);
    expect(JSON.stringify(body)).not.toContain(TOKEN);
  });

  it("lists which started subsystem gives records and which takes them", async () => {
    await startBoth();
    const answer = await fetch(`${orgMeUrl}/api/subsystems`);
    const { subsystems } = (await answer.json()) as {
      subsystems: { name: string; exports: boolean; imports: boolean }[];
    };
    expect(
      subsystems.map(({ name, exports, imports }) => ({
        name,
        exports,
        imports,
      })),
    ).toEqual([
      { name: "reelbox", exports: true, imports: false },
      { name: "emailtodisk", exports: false, imports: true },
    ]);
  });

  it("names a record that the source does not give and goes on with the next", async () => {
    await startBoth();
    const { body } = await send({
      from: "reelbox",
      to: "emailtodisk",
      paths: ["gone.mp4", "a/Talk [x].mp4"],
    });
    const result = body as SubsystemSendResult;
    expect(result.problems).toEqual([
      {
        path: "gone.mp4",
        detail: "GET /export antwortet mit Status 404. No such file.",
      },
    ]);
    expect(result.sent.map((s) => s.path)).toEqual(["a/Talk [x].mp4"]);
    expect(got.announced).toHaveLength(1);
  });

  it("names a record whose file has another size than announced and goes on with the next", async () => {
    videoSize = VIDEO.length + 1;
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await startBoth();
    const { status, body } = await send({
      from: "reelbox",
      to: "emailtodisk",
      paths: ["a/Talk [x].mp4", "gone.mp4"],
    });
    expect(status).toBe(200);
    expect((body as SubsystemSendResult).problems.map((p) => p.path)).toEqual([
      "a/Talk [x].mp4",
      "gone.mp4",
    ]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("answers 409 when a subsystem stopped and left its certificate", async () => {
    await startBoth();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const [reelbox] = others.splice(0, 1);
    await new Promise((resolve) => reelbox.close(resolve));
    expect(
      await send({ from: "reelbox", to: "emailtodisk", paths: ["x"] }),
    ).toEqual({
      status: 409,
      body: { error: "Das Subsystem reelbox ist nicht gestartet." },
    });
    logged.mockRestore();
  });

  it("answers 409 when the source gives nothing or the target takes nothing", async () => {
    await startBoth(false, true);
    const request = { from: "reelbox", to: "emailtodisk", paths: ["x"] };
    expect(await send(request)).toEqual({
      status: 409,
      body: { error: "Das Subsystem reelbox gibt keine Daten ab." },
    });
    for (const s of others.splice(0)) s.close();
    await startBoth(true, false);
    expect(await send(request)).toEqual({
      status: 409,
      body: { error: "Das Subsystem emailtodisk nimmt keine Daten an." },
    });
    expect(got.announced).toEqual([]);
  });

  it("answers 404 for a subsystem that is not listed and 400 for a wrong body", async () => {
    await startBoth();
    expect(
      (await send({ from: "reelbox", to: "odisee26", paths: ["x"] })).status,
    ).toBe(404);
    expect((await send({ from: "reelbox", to: "emailtodisk" })).status).toBe(
      400,
    );
  });
});
