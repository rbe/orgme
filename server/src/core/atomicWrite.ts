/**
 * Crash-safe file writes.
 *
 * Every storage helper in this repo persists JSON (or markdown) with a
 * full-file replace (see ADR-0002 decision 2). A plain `fs.writeFileSync` truncates
 * the target before the new bytes land, so a crash or full disk mid-write
 * leaves a corrupt (partially written) file behind.
 *
 * `atomicWriteFileSync` writes to a temp file in the *same* directory as the
 * target (same filesystem, so the final `renameSync` is atomic on POSIX and
 * near-atomic on Windows) and only then renames it over the target. Callers
 * keep the same synchronous, full-replace semantics; only the failure mode
 * changes: a failed write leaves the previous file intact instead of a
 * half-written one.
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";

/** Encoding used for all atomic writes — every current call site already uses "utf8"/"utf-8", which are the same encoding in Node. */
const ENCODING = "utf8";

/**
 * Write `data` to `filePath`, replacing any existing content, without ever
 * leaving a truncated/partial file at `filePath` if the process crashes or
 * the write fails partway through.
 *
 * Caller is responsible for ensuring `path.dirname(filePath)` already
 * exists (unchanged from prior direct-`writeFileSync` behaviour). A file with a
 * secret passes `mode`, which the temp file has from the start.
 */
export function atomicWriteFileSync(
  filePath: string,
  data: string,
  mode?: number,
): void {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  const suffix = `${process.pid}-${crypto.randomBytes(6).toString("hex")}`;
  // Leading "." plus a suffix that never ends in ".json" (or any other
  // extension a listing filter might match) so directory listings that
  // derive keys/months from filenames never pick up temp files mid-write.
  const tmpFile = path.join(dir, `.${base}.tmp-${suffix}`);

  try {
    fs.writeFileSync(tmpFile, data, { encoding: ENCODING, mode });
    fs.renameSync(tmpFile, filePath);
  } finally {
    // On success the rename already moved tmpFile away, so this is a no-op.
    // On failure (write or rename threw) this removes the stray temp file.
    if (fs.existsSync(tmpFile)) {
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        /* best-effort cleanup only */
      }
    }
  }
}
