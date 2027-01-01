/**
 * The Apple ID and the app password (ADR-2027-01-01-rs6 rule 2). The file is
 * outside the data root, which the owner copies as a backup, and its name holds
 * the id of the data root, so another data root never finds it.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { atomicWriteFileSync } from "../../core/atomicWrite.ts";
import {
  isJsonObject,
  readJsonFile,
  UnreadableDataFileError,
} from "../../core/dataFile.ts";
import type { ICloudLogin } from "./icloudFetch.ts";

export function settingsFolder(env: NodeJS.ProcessEnv = process.env): string {
  const config = env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  return env.ORGME_SETTINGS_DIR || path.join(config, "orgme");
}

const loginPath = (folder: string, rootId: string) =>
  path.join(folder, `icloud-${rootId}.json`);

const isLogin = (value: unknown) =>
  isJsonObject(value) &&
  typeof value.appleId === "string" &&
  typeof value.password === "string";

export function readLogin(folder: string, rootId: string): ICloudLogin | null {
  const file = loginPath(folder, rootId);
  try {
    return readJsonFile<ICloudLogin | null>(file, null, isLogin);
  } catch (err) {
    // The cause quotes the file, and the log writes each cause.
    if (err instanceof UnreadableDataFileError)
      throw new UnreadableDataFileError(file, "shape");
    throw err;
  }
}

export function writeLogin(
  folder: string,
  rootId: string,
  { appleId, password }: ICloudLogin,
): void {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const text = JSON.stringify({ appleId, password });
  atomicWriteFileSync(loginPath(folder, rootId), text, 0o600);
}

export function deleteLogin(folder: string, rootId: string): void {
  fs.rmSync(loginPath(folder, rootId), { force: true });
}
