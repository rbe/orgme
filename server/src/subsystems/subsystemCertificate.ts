/**
 * The certificate that OrgMe trusts for a subsystem (ADR-0025 decision 4,
 * rule 12 of rbe/orgme-contract ADR-0001 in contract version 3).
 *
 * A subsystem serves HTTPS only and writes its self-signed certificate to
 * `<data root>/<name>/tls/cert.pem`, the folder where OrgMe also reads
 * `<name>/token`. OrgMe trusts that one certificate for that subsystem and no
 * other, so it passes it as the only trusted root of the connection. It reads
 * the file at each call and builds a new connection pool when the content
 * changed, so a new certificate needs no OrgMe restart. Without the file the
 * subsystem counts as not started.
 */

import fs from "node:fs";
import path from "node:path";
import { Agent } from "undici";

const TLS_DIR_NAME = "tls";
const CERT_FILE_NAME = "cert.pem";

/** `<data root>/<name>/tls/cert.pem`. */
export function certificateFilePath(dataRoot: string, name: string): string {
  return path.join(dataRoot, name, TLS_DIR_NAME, CERT_FILE_NAME);
}

/**
 * The PEM text of the certificate in `file`, or `null` when the file does not
 * exist or is empty. Any other read failure throws, and the message has only
 * `shownName` of the file.
 */
function readCertificate(file: string, shownName: string): string | null {
  try {
    const pem = fs.readFileSync(file, "utf8");
    return pem.trim() === "" ? null : pem;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw new Error(`Cannot read the certificate file ${shownName}`, {
      cause: e,
    });
  }
}

interface PinnedPool {
  pem: string;
  agent: Agent;
}

/** How long a connection may be silent. Undici ends it after 5 minutes when nothing is set. */
type SilenceLimits = Pick<Agent.Options, "headersTimeout" | "bodyTimeout">;

const pools = new Map<string, PinnedPool>();

/**
 * The `dispatcher` option of `fetch` that trusts only the certificate in
 * `file`, or `null` when that file does not exist. The type is `object`
 * because `RequestInit` of Node types the option with `undici-types`, which
 * differs from the types of the `undici` package.
 */
export function dispatcherOfCertificate(
  file: string,
  shownName: string,
  limits: SilenceLimits = {},
): object | null {
  const pem = readCertificate(file, shownName);
  const pooled = pools.get(file);
  if (pem === null) {
    void pooled?.agent.close();
    pools.delete(file);
    return null;
  }
  if (pooled?.pem === pem) return pooled.agent;
  // close() lets requests in flight on the old certificate finish.
  void pooled?.agent.close();
  const agent = new Agent({ ...limits, connect: { ca: pem } });
  pools.set(file, { pem, agent });
  return agent;
}

/** `dispatcherOfCertificate` for the certificate file of the subsystem `name`. */
export function pinnedDispatcher(
  dataRoot: string,
  name: string,
): object | null {
  return dispatcherOfCertificate(
    certificateFilePath(dataRoot, name),
    `${name}/${TLS_DIR_NAME}/${CERT_FILE_NAME}`,
  );
}
