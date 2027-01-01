/**
 * One rule for every JSON data file the server owns (ADR-0002 decision 4,
 * ORGME-UNREADABLE-OVERWRITE):
 *
 * - a file that does **not exist** is empty — the caller's `ifMissing` value;
 * - a file that exists but cannot be read, is not valid JSON, or has the wrong
 *   shape is an **error**, never "empty": `UnreadableDataFileError`, which the
 *   API answers as a German 500 naming the file;
 * - such a file is **never overwritten**: `writeJsonFile` refuses, so a hand
 *   edit with one stray comma survives until the owner repairs it.
 *
 * Before this, every store read an unparseable file as empty and the next
 * write replaced it: one stray comma in `tx_2026-03.json` and the next
 * single-row POST left one row of three; one in `fdv2_cats.json` and the next
 * start re-seeded the categories over it.
 */

import fs from "fs";
import path from "path";
import { atomicWriteFileSync } from "./atomicWrite.ts";

type Reason = "json" | "shape" | "frontmatter";

const REASON_COPY: Record<Reason, string> = {
  json: "ist beschädigt (kein gültiges JSON)",
  shape: "hat einen unerwarteten Inhalt",
  // A markdown file whose `---` block is not valid YAML (`journal/markdown.ts`).
  frontmatter: "ist beschädigt (ungültiger YAML-Kopf)",
};

/**
 * `OrgMe/settings.json` — the file's folder and name. Never the absolute
 * path: it names the owner's home directory, and the folder plus the file
 * name are all they need to find it in the data directory.
 */
export function displayPathOf(filePath: string): string {
  return `${path.basename(path.dirname(filePath))}/${path.basename(filePath)}`;
}

export class UnreadableDataFileError extends Error {
  /** HTTP status `apiErrorHandler` answers with. */
  readonly status = 500;
  /**
   * The message is curated German copy that names only the file, never its
   * content, so the global handler may send it despite the 5xx
   * (`core/errorHandler.ts`). The parse error itself — which quotes the
   * file — stays in `cause`, for the server log.
   */
  readonly expose = true;
  readonly filePath: string;

  /**
   * `detail` names what is wrong in German, such as the entry of a list. It
   * must quote no content of the file that could be private.
   */
  constructor(
    filePath: string,
    reason: Reason,
    cause?: unknown,
    detail?: string,
  ) {
    super(
      `Die Datei ${displayPathOf(filePath)} ${REASON_COPY[reason]}${detail ? ` (${detail})` : ""} und wurde nicht verändert — bitte reparieren oder aus einer Sicherung wiederherstellen`,
      { cause },
    );
    this.name = "UnreadableDataFileError";
    this.filePath = filePath;
  }
}

/** Shape guard: a JSON array (month files, collections). */
export const isJsonArray = (v: unknown): v is unknown[] => Array.isArray(v);

/** Shape guard: a JSON object that is not an array (single-object documents). */
export const isJsonObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Shape guard for KV values, which may be any JSON. */
export const isAnyJson = (_v: unknown): boolean => true;

/**
 * Parsed content of `filePath`, or `ifMissing` when the file does not exist.
 * Throws `UnreadableDataFileError` when its content is not valid JSON or
 * `accept` rejects its shape — never returns "empty" for a file that exists.
 * Any other read failure (permissions, a directory in the file's place) is an
 * internal error: the API answers the generic 500 and the log names the file.
 */
export function readJsonFile<T>(
  filePath: string,
  ifMissing: T,
  accept: (v: unknown) => boolean,
): T {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    // ENOTDIR: a parent path is a file, so this file cannot exist either.
    if (code === "ENOENT" || code === "ENOTDIR") return ifMissing;
    throw new Error(`Cannot read ${filePath}`, { cause: e });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new UnreadableDataFileError(filePath, "json", e);
  }
  if (!accept(parsed)) throw new UnreadableDataFileError(filePath, "shape");
  return parsed as T;
}

/**
 * Atomically replace `filePath` with `value` as indented JSON — unless the
 * file exists and `readJsonFile` could not read it with the same `accept`:
 * then this throws `UnreadableDataFileError` and the file keeps every byte.
 *
 * The check covers the writers that do not read first (a bulk `PUT` of a
 * month, a KV `PUT`); the read-modify-write paths have already thrown.
 */
export function writeJsonFile(
  filePath: string,
  value: unknown,
  accept: (v: unknown) => boolean,
): void {
  readJsonFile(filePath, undefined, accept);
  atomicWriteFileSync(filePath, JSON.stringify(value, null, 2));
}
