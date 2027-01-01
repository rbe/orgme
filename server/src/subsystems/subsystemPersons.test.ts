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
import { personsOfBody } from "./subsystemPersons.ts";
import { apiErrorHandler } from "../core/errorHandler.ts";

/**
 * Decision 15 with rule 19 of rbe/orgme-contract: OrgMe asks
 * `GET /persons?id=` of each started subsystem whose health says
 * `"persons": true`, and puts the linked persons together.
 */

const TOKEN = "d".repeat(64);
const MIA = { title: "Mia", text: "Planer", href: "person?id=1" };

describe("personsOfBody", () => {
  it("names the subsystem, takes an empty page, and keeps at most 200 persons", () => {
    const persons = Array.from({ length: 201 }, () => ({ ...MIA, href: "" }));
    const found = personsOfBody("erechnung", { persons });
    expect(found).toHaveLength(200);
    expect(found?.[0]).toEqual({ subsystem: "erechnung", ...MIA, href: "" });
  });

  it("refuses a body without persons or with a page outside the mount place", () => {
    expect(personsOfBody("erechnung", null)).toBeNull();
    expect(personsOfBody("erechnung", { persons: "no" })).toBeNull();
    expect(
      personsOfBody("erechnung", { persons: [{ ...MIA, href: "/entity/1" }] }),
    ).toBeNull();
  });
});

describe("GET /api/subsystems/persons", () => {
  let dataRoot: string;
  let orgMe: Server;
  const subsystems: HttpsServer[] = [];
  let asked: string[];

  /** Starts a subsystem. Without `announces`, its health has no persons. */
  async function startSubsystem(name: string, body: unknown, announces = true) {
    const app = express();
    app.use((req, res, next) => {
      if (req.headers.authorization === `Bearer ${TOKEN}`) next();
      else res.status(401).end();
    });
    app.get("/health", (_req, res) => {
      res.json({ name, version: "1.0.0", contract: 4, persons: announces });
    });
    app.get("/persons", (req, res) => {
      asked.push(`${name}:${String(req.query.id)}`);
      res.json(body);
    });
    const { server, origin, cert } = await listenHttps(app);
    subsystems.push(server as HttpsServer);
    writeSubsystemCertificate(dataRoot, name, cert);
    fs.writeFileSync(path.join(dataRoot, name, "token"), TOKEN, {
      mode: 0o600,
    });
    return { name, url: origin };
  }

  function list(entries: unknown[]) {
    fs.writeFileSync(
      path.join(dataRoot, "subsystems.json"),
      JSON.stringify({ subsystems: entries }),
    );
  }

  async function persons(query: string) {
    const { port } = orgMe.address() as AddressInfo;
    const answer = await fetch(
      `http://127.0.0.1:${port}/api/subsystems/persons${query}`,
    );
    return { status: answer.status, body: await answer.json() };
  }

  beforeEach(async () => {
    asked = [];
    dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-persons-"));
    const app = express();
    app.use("/api/subsystems", createSubsystemsRouter(dataRoot));
    app.use(apiErrorHandler);
    await new Promise<void>((resolve) => {
      orgMe = app.listen(0, "127.0.0.1", () => resolve());
    });
  });

  afterEach(() => {
    orgMe.close();
    for (const server of subsystems.splice(0)) server.close();
    fs.rmSync(dataRoot, { recursive: true, force: true });
  });

  it("puts the linked persons together and names a wrong answer", async () => {
    list([
      await startSubsystem("ernaehrung", { persons: [MIA] }),
      await startSubsystem("erechnung", { buyers: [] }),
      await startSubsystem("dashboard", { persons: [MIA] }, false),
      { name: "reelbox" },
    ]);

    const { status, body } = await persons("?id=p%201");

    expect(status).toBe(200);
    expect(body).toEqual({
      persons: [{ subsystem: "ernaehrung", ...MIA }],
      problems: [
        {
          subsystem: "erechnung",
          detail: "GET /persons antwortet nicht im Format des Vertrags.",
        },
      ],
    });
    expect(asked.sort()).toEqual(["erechnung:p 1", "ernaehrung:p 1"]);
  });

  it("answers 400 without an id or with a long one", async () => {
    expect((await persons("")).status).toBe(400);
    expect((await persons(`?id=${"x".repeat(201)}`)).status).toBe(400);
  });
});
