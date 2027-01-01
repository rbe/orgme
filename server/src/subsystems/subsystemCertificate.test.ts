// id: ADR-0025
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:https";
import { generateSelfSignedCertificate } from "../core/tlsCert.ts";
import { listenHttps, writeSubsystemCertificate } from "./httpsTestServer.ts";
import { certificateFilePath } from "./subsystemCertificate.ts";
import { checkSubsystem } from "./subsystemHealth.ts";

/**
 * Rule 12 of the contract (version 3): OrgMe trusts, for a subsystem, only
 * the certificate in `<data root>/<name>/tls/cert.pem`.
 */

function healthApp(): express.Express {
  const app = express();
  app.get("/health", (_req, res) => {
    res.json({ name: "bookmarks", version: "1.2.3", contract: 4 });
  });
  return app;
}

describe("the certificate that OrgMe trusts for a subsystem", () => {
  let dataRoot: string;
  const servers: Server[] = [];

  const start = async () => {
    const started = await listenHttps(healthApp());
    servers.push(started.server);
    return started;
  };

  beforeEach(() => {
    dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-subsystem-tls-"));
  });

  afterEach(() => {
    for (const s of servers.splice(0)) s.close();
    fs.rmSync(dataRoot, { recursive: true, force: true });
  });

  it("keeps the certificate in the tls folder of the data folder of the subsystem", () => {
    expect(certificateFilePath("/root", "bookmarks")).toBe(
      path.join("/root", "bookmarks", "tls", "cert.pem"),
    );
  });

  it("shows a subsystem as not started when its certificate file does not exist", async () => {
    const { origin } = await start();
    const state = await checkSubsystem(dataRoot, { name: "bookmarks", origin });
    expect(state.state).toBe("not-started");
  });

  it("shows a subsystem as started when it serves the certificate of the file", async () => {
    const { origin, cert } = await start();
    writeSubsystemCertificate(dataRoot, "bookmarks", cert);
    const state = await checkSubsystem(dataRoot, { name: "bookmarks", origin });
    expect(state).toMatchObject({ state: "started", version: "1.2.3" });
  });

  it("refuses a subsystem that serves another certificate than the file holds", async () => {
    const { origin } = await start();
    writeSubsystemCertificate(
      dataRoot,
      "bookmarks",
      generateSelfSignedCertificate().cert,
    );
    const state = await checkSubsystem(dataRoot, { name: "bookmarks", origin });
    expect(state.state).toBe("not-started");
  });

  it("trusts a new certificate without a restart of OrgMe", async () => {
    const first = await start();
    writeSubsystemCertificate(dataRoot, "bookmarks", first.cert);
    const entry = { name: "bookmarks" as const, origin: first.origin };
    expect((await checkSubsystem(dataRoot, entry)).state).toBe("started");

    const second = await start();
    expect(
      (
        await checkSubsystem(dataRoot, {
          name: "bookmarks",
          origin: second.origin,
        })
      ).state,
    ).toBe("not-started");
    writeSubsystemCertificate(dataRoot, "bookmarks", second.cert);
    expect(
      (
        await checkSubsystem(dataRoot, {
          name: "bookmarks",
          origin: second.origin,
        })
      ).state,
    ).toBe("started");
  });

  it("does not trust the certificate of another subsystem", async () => {
    const { origin, cert } = await start();
    writeSubsystemCertificate(dataRoot, "reelbox", cert);
    const state = await checkSubsystem(dataRoot, { name: "bookmarks", origin });
    expect(state.state).toBe("not-started");
  });
});
