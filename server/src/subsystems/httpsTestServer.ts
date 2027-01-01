/**
 * Test helper: a local HTTPS server with a self-signed certificate, and the
 * certificate file in the place where OrgMe reads it (ADR-0025 decision 4).
 */

import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type express from "express";
import { generateSelfSignedCertificate } from "../core/tlsCert.ts";
import { certificateFilePath } from "./subsystemCertificate.ts";

export interface HttpsTestServer {
  server: https.Server;
  origin: string;
  cert: string;
}

/** Starts `app` on 127.0.0.1 with a fresh certificate. */
export function listenHttps(app: express.Express): Promise<HttpsTestServer> {
  const { cert, key } = generateSelfSignedCertificate();
  return new Promise((resolve) => {
    const server = https.createServer({ cert, key }, app);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, origin: `https://127.0.0.1:${port}`, cert });
    });
  });
}

/** Writes `cert` to `<data root>/<name>/tls/cert.pem`. */
export function writeSubsystemCertificate(
  dataRoot: string,
  name: string,
  cert: string,
): void {
  const file = certificateFilePath(dataRoot, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, cert);
}
