/**
 * The state of each listed subsystem (ADR-0025 decision 9): OrgMe asks
 * `GET /health` of the contract (rbe/orgme-contract ADR-0001 rule 2) and
 * reports `started`, `not-started`, or `error`.
 */

import { CONTRACT_VERSION } from "@rbe/orgme-contract";
import type { SubsystemStatus } from "../../../shared/src/subsystems/subsystemTypes.ts";
import { type ListedSubsystem, subsystemBase } from "./subsystemList.ts";
import { planPod } from "./podPlan.ts";
import { pinnedDispatcher } from "./subsystemCertificate.ts";
import { authorizationHeader, readSubsystemToken } from "./subsystemToken.ts";

/** How long OrgMe waits for `GET /health`. It reads no file, so it is fast. */
export const HEALTH_TIMEOUT_MS = 1500;

/**
 * How the owner starts a subsystem. A member of the pod starts with OrgMe
 * from its image (decision 8); a subsystem on another port runs alone.
 */
export function startHintOf(entry: ListedSubsystem): string {
  if (planPod([entry]).members.length === 0)
    return `Im Repository rbe/${entry.name} mit „make run“ starten.`;
  return `Im Repository rbe/${entry.name} mit „make image“ das Image bauen, dann OrgMe mit „make run“ neu starten.`;
}

function isHealthBody(
  v: unknown,
  name: string,
): v is {
  version: string;
  contract: number;
  export?: unknown;
  import?: unknown;
  tools?: unknown;
} {
  if (typeof v !== "object" || v === null) return false;
  const body = v as Record<string, unknown>;
  return (
    body.name === name &&
    typeof body.version === "string" &&
    typeof body.contract === "number"
  );
}

function status(
  entry: ListedSubsystem,
  state: SubsystemStatus["state"],
  version: string | null = null,
  detail: string | null = null,
): SubsystemStatus {
  return {
    name: entry.name,
    state,
    version,
    detail,
    startHint: startHintOf(entry),
    exports: false,
    imports: false,
    tools: false,
  };
}

function errorStatus(
  entry: ListedSubsystem,
  httpStatus: number,
): SubsystemStatus {
  const detail =
    httpStatus === 401
      ? `Das Subsystem lehnt das Token ab. Die Datei ${entry.name}/token passt nicht zum laufenden Subsystem.`
      : `GET /health antwortet mit Status ${httpStatus}.`;
  return status(entry, "error", null, detail);
}

async function bodyStatus(
  entry: ListedSubsystem,
  answer: Response,
): Promise<SubsystemStatus> {
  const body: unknown = await answer.json().catch(() => null);
  if (!isHealthBody(body, entry.name)) {
    return status(
      entry,
      "error",
      null,
      "GET /health antwortet nicht im Format des Vertrags.",
    );
  }
  if (body.contract !== CONTRACT_VERSION) {
    const detail = `Das Subsystem folgt Vertrag ${body.contract}, OrgMe erwartet Vertrag ${CONTRACT_VERSION}.`;
    return status(entry, "error", body.version, detail);
  }
  return {
    ...status(entry, "started", body.version),
    exports: body.export === true,
    imports: body.import === true,
    tools: body.tools === true,
  };
}

/** The state of one subsystem. Never throws for a subsystem that does not answer. */
export async function checkSubsystem(
  dataRoot: string,
  entry: ListedSubsystem,
  timeoutMs = HEALTH_TIMEOUT_MS,
): Promise<SubsystemStatus> {
  // Without the certificate file the subsystem has not started (rule 12).
  // A file that OrgMe cannot read marks this subsystem only, so the list
  // still shows every other subsystem.
  let dispatcher: object | null;
  try {
    dispatcher = pinnedDispatcher(dataRoot, entry.name);
  } catch (e) {
    return status(entry, "error", null, (e as Error).message);
  }
  if (dispatcher === null) return status(entry, "not-started");
  const headers = authorizationHeader(readSubsystemToken(dataRoot, entry.name));
  let answer: Response;
  try {
    answer = await fetch(`${subsystemBase(entry)}/health`, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      dispatcher,
    } as RequestInit);
  } catch {
    return status(entry, "not-started");
  }
  if (answer.status !== 200) {
    await answer.body?.cancel();
    return errorStatus(entry, answer.status);
  }
  return bodyStatus(entry, answer);
}

/** The state of every listed subsystem, checked at the same time. */
export function checkSubsystems(
  dataRoot: string,
  list: ListedSubsystem[],
  timeoutMs = HEALTH_TIMEOUT_MS,
): Promise<SubsystemStatus[]> {
  return Promise.all(
    list.map((entry) => checkSubsystem(dataRoot, entry, timeoutMs)),
  );
}
