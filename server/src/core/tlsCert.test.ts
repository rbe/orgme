// id: ADR-0018
import { X509Certificate } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ensureServerCertificate,
  generateSelfSignedCertificate,
} from "./tlsCert.ts";

const dirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-tls-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    fs.rmSync(dir, { recursive: true, force: true });
});

describe("ensureServerCertificate", () => {
  it("writes a key the certificate matches, under the data directory", () => {
    const dir = tempDir();
    const certPath = path.join(dir, "tls", "cert.pem");
    const keyPath = path.join(dir, "tls", "key.pem");
    const first = ensureServerCertificate({ certPath, keyPath });
    expect(first.wrote).toBe(true);
    expect(fs.statSync(path.dirname(certPath)).mode & 0o777).toBe(0o700);
    expect(fs.statSync(keyPath).mode & 0o777).toBe(0o600);

    const certificate = new X509Certificate(first.cert);
    expect(certificate.checkIP("127.0.0.1")).toBe("127.0.0.1");
    expect(certificate.checkHost("localhost")).toBe("localhost");

    const second = ensureServerCertificate({ certPath, keyPath });
    expect(second.wrote).toBe(false);
    expect(second.cert.equals(first.cert)).toBe(true);
  });

  it("refuses a certificate that does not match the key", () => {
    const dir = tempDir();
    const certPath = path.join(dir, "tls", "cert.pem");
    const keyPath = path.join(dir, "tls", "key.pem");
    const one = generateSelfSignedCertificate();
    const two = generateSelfSignedCertificate();
    fs.mkdirSync(path.dirname(certPath), { recursive: true });
    fs.writeFileSync(certPath, one.cert);
    fs.writeFileSync(keyPath, two.key);
    expect(() => ensureServerCertificate({ certPath, keyPath })).toThrow(
      /does not match/,
    );
  });
});
