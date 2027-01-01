/**
 * The two secrets of OrgMe's own API (ADR-0004 decision 12), in
 * `<data root>/orgme/`:
 *
 * - `token` opens `/api` and signs the links and the cookies of the browser.
 * - `mcp-token` opens only `/mcp`, because `/api` can change bookings and an
 *   MCP client must not.
 *
 * They have the form of the token file of rbe/orgme-contract (rule 5): 64
 * lower-case hexadecimal characters and one line feed, mode `0600`. No other
 * module reads or writes them. A secret never goes into a log line or an error.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readTokenFile } from "../subsystems/subsystemToken.ts";

export const ACCESS_DIR_NAME = "orgme";

export type AccessTokenName = "token" | "mcp-token";

const TOKEN_RE = /^[0-9a-f]{64}$/;

/** An error whose text the terminal may show: it names a file and no content. */
export class AccessTokenError extends Error {}

const shownName = (name: AccessTokenName) => `${ACCESS_DIR_NAME}/${name}`;

export function accessTokenPath(
  dataRoot: string,
  name: AccessTokenName,
): string {
  return path.join(dataRoot, ACCESS_DIR_NAME, name);
}

/**
 * The secret, or `null` when the file is missing or holds anything but a
 * token. An empty or damaged file must open nothing, because the secret is
 * also the key of the signatures.
 */
export function readAccessToken(
  dataRoot: string,
  name: AccessTokenName,
): string | null {
  const token = readTokenFile(accessTokenPath(dataRoot, name), shownName(name));
  return token !== null && TOKEN_RE.test(token) ? token : null;
}

function createTokenFile(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(file, `${randomBytes(32).toString("hex")}\n`, {
      flag: "wx",
      mode: 0o600,
    });
  } catch (err) {
    // Another program of OrgMe wrote it, or it was there: it stays.
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
  }
}

/** The secret. Writes a missing file, and refuses one that holds no token. */
export function ensureAccessToken(
  dataRoot: string,
  name: AccessTokenName,
): string {
  const file = accessTokenPath(dataRoot, name);
  createTokenFile(file);
  fs.chmodSync(file, 0o600);
  const token = readAccessToken(dataRoot, name);
  if (token === null) {
    throw new AccessTokenError(
      `${shownName(name)} in the data root holds no valid token. Delete the file and start OrgMe again.`,
    );
  }
  return token;
}

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Compares two secrets in constant time, also when their lengths differ. */
export function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}
