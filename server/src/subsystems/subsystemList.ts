/**
 * The list of subsystems of the OrgMe shell (ADR-0025 decision 4).
 *
 * The owner writes `<data root>/subsystems.json`:
 *
 *     { "subsystems": [{ "name": "bookmarks" }, { "name": "reelbox", "url": "https://127.0.0.1:8787" }] }
 *
 * A missing file is an empty list, so OrgMe starts without any subsystem
 * (decision 9). `url` is optional and must be https (rule 12 of the contract:
 * a subsystem serves HTTPS only); without it the address is the fixed port
 * of the contract on 127.0.0.1. A `url` may carry a path in front of the
 * routes, such as `https://127.0.0.1:8080/odisee` (ADR-0025 decision 4). The token file is always
 * `<data root>/<name>/token` (rbe/orgme-contract ADR-0001 rule 6), so the
 * list does not name it.
 */

import path from "node:path";
import { SUBSYSTEM_PORTS, type SubsystemName } from "@rbe/orgme-contract";
import { readJsonFile, UnreadableDataFileError } from "../core/dataFile.ts";

export const SUBSYSTEM_LIST_FILE = "subsystems.json";

/** One entry of the list, with its address resolved. */
export interface ListedSubsystem {
  name: SubsystemName;
  /** Origin of the subsystem, such as `https://127.0.0.1:4173`. No path. */
  origin: string;
  /**
   * Path in front of every route of the subsystem, such as `/odisee`, without
   * a trailing slash. Absent or empty when the routes start at `/`.
   */
  path?: string;
}

/** The address in front of each route of `entry`: its origin and its path. */
export function subsystemBase(entry: ListedSubsystem): string {
  return `${entry.origin}${entry.path ?? ""}`;
}

interface SubsystemListFile {
  subsystems: { name: string; url?: string }[];
}

/** Host names that mean this machine (ADR-0025 decision 3: loopback only). */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function isSubsystemName(name: string): name is SubsystemName {
  return Object.hasOwn(SUBSYSTEM_PORTS, name);
}

/** One segment of the path of an address: no dot segment, no escape. */
const PATH_SEGMENT = /^[A-Za-z0-9_~-][A-Za-z0-9._~-]*$/;

/**
 * The origin and the path of `url` when it is an https URL on a loopback host
 * without a user, a query, or a fragment, otherwise `null`. The path may name
 * the folder of the routes, such as `/odisee` (owner, 2026-12-19).
 */
export function loopbackAddress(
  url: string,
): { origin: string; path: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.search || parsed.hash || url.includes("?") || url.includes("#"))
    return null;
  const segments = parsed.pathname.split("/").filter((s) => s !== "");
  if (!segments.every((s) => PATH_SEGMENT.test(s))) return null;
  const path = segments.length === 0 ? "" : `/${segments.join("/")}`;
  return { origin: parsed.origin, path };
}

/** What is wrong with entry `index` (counted from 1), in German, or `null`. */
function entryProblem(v: unknown, index: number): string | null {
  if (typeof v !== "object" || v === null || Array.isArray(v))
    return `Eintrag ${index} ist kein Objekt`;
  const entry = v as Record<string, unknown>;
  if (typeof entry.name !== "string")
    return `Eintrag ${index} hat keinen Namen`;
  if (!isSubsystemName(entry.name))
    return `Eintrag ${index}: Name „${entry.name}“ ist kein bekanntes Subsystem (bekannt: ${Object.keys(SUBSYSTEM_PORTS).join(", ")})`;
  if (entry.url === undefined) return null;
  if (typeof entry.url === "string" && loopbackAddress(entry.url) !== null)
    return null;
  return `Eintrag ${index} (${entry.name}): url muss mit https:// beginnen, auf 127.0.0.1, localhost oder [::1] zeigen und darf keinen Benutzer, keine Query und kein Fragment haben`;
}

/**
 * What is wrong with the content of `subsystems.json`, in German, or `null`
 * when the shape holds: known names, loopback URLs, no name twice.
 */
export function subsystemListProblem(v: unknown): string | null {
  if (typeof v !== "object" || v === null || Array.isArray(v))
    return "der Inhalt ist kein Objekt";
  const list = (v as Record<string, unknown>).subsystems;
  if (!Array.isArray(list)) return "die Liste „subsystems“ fehlt";
  for (const [i, entry] of list.entries()) {
    const problem = entryProblem(entry, i + 1);
    if (problem) return problem;
  }
  const seen = new Set<string>();
  for (const entry of list as { name: string }[]) {
    if (seen.has(entry.name))
      return `Subsystem „${entry.name}“ steht mehr als einmal in der Liste`;
    seen.add(entry.name);
  }
  return null;
}

/** Shape guard of `subsystems.json`: known names, loopback URLs, no name twice. */
export function isSubsystemListFile(v: unknown): boolean {
  return subsystemListProblem(v) === null;
}

function resolveEntry(entry: { name: string; url?: string }): ListedSubsystem {
  const name = entry.name as SubsystemName;
  if (!entry.url)
    return { name, origin: `https://127.0.0.1:${SUBSYSTEM_PORTS[name]}` };
  // isSubsystemListFile accepted the file, so the address is set.
  const address = loopbackAddress(entry.url) as {
    origin: string;
    path: string;
  };
  return address.path === ""
    ? { name, origin: address.origin }
    : { name, origin: address.origin, path: address.path };
}

/**
 * The listed subsystems, in the order of the file. Throws
 * `UnreadableDataFileError` when the file is not valid JSON or breaks the
 * shape, and names the file.
 */
export function readSubsystemList(dataRoot: string): ListedSubsystem[] {
  const file = path.join(dataRoot, SUBSYSTEM_LIST_FILE);
  const content = readJsonFile<unknown>(file, { subsystems: [] }, () => true);
  const problem = subsystemListProblem(content);
  if (problem)
    throw new UnreadableDataFileError(file, "shape", undefined, problem);
  return (content as SubsystemListFile).subsystems.map(resolveEntry);
}
