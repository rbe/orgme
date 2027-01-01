/**
 * The token that the OrgMe server sends to a subsystem (ADR-0025 decision 5,
 * rbe/orgme-contract ADR-0001 rules 5 and 6).
 *
 * The subsystem writes the file at its first start. OrgMe only reads it, at
 * each request, so a token that appears after OrgMe started is used without
 * a restart. The token never goes into a log line, an answer, or a page.
 */

import fs from "node:fs";
import path from "node:path";
import { TOKEN_FILE_NAME } from "@rbe/orgme-contract";

/** `<data root>/<name>/token`. */
export function tokenFilePath(dataRoot: string, name: string): string {
  return path.join(dataRoot, name, TOKEN_FILE_NAME);
}

/**
 * The token in `file`, without the line feed at the end, or `null` when the
 * file does not exist. Any other read failure throws, and the message has only
 * `shownName` of the file.
 */
export function readTokenFile(file: string, shownName: string): string | null {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw new Error(`Cannot read the token file ${shownName}`, { cause: e });
  }
  const token = raw.replace(/\r?\n$/, "");
  return token === "" ? null : token;
}

/** The token of the subsystem `name`, or `null`: then it runs without a token. */
export function readSubsystemToken(
  dataRoot: string,
  name: string,
): string | null {
  return readTokenFile(
    tokenFilePath(dataRoot, name),
    `${name}/${TOKEN_FILE_NAME}`,
  );
}

/** The request headers that carry the token, or none without a token. */
export function authorizationHeader(
  token: string | null,
): Record<string, string> {
  return token === null ? {} : { authorization: `Bearer ${token}` };
}
