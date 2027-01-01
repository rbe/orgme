/**
 * Which listed subsystems `make run` starts in the OrgMe pod (ADR-0025
 * decision 8).
 *
 * The pod starts a listed subsystem when the OrgMe server calls it on the
 * fixed port of the contract on 127.0.0.1, because only then the container
 * in the pod is the address that the server calls. `emailtodisk` is a
 * member like each other subsystem: its image serves the archive, and the
 * owner imports with `corpus` on the host (owner, 2026-12-13).
 */

import { SUBSYSTEM_PORTS, type SubsystemName } from "@rbe/orgme-contract";
import type { ListedSubsystem } from "./subsystemList.ts";

/** One container of the pod besides OrgMe. */
export interface PodMember {
  name: SubsystemName;
  port: number;
}

/** A listed subsystem that the pod does not start, with the reason for the owner. */
export interface PodSkip {
  name: SubsystemName;
  reason: string;
}

export interface PodPlan {
  members: PodMember[];
  skipped: PodSkip[];
}

function fixedOrigin(name: SubsystemName): string {
  return `https://127.0.0.1:${SUBSYSTEM_PORTS[name]}`;
}

function skipReason(subsystem: ListedSubsystem): string | null {
  if (subsystem.origin !== fixedOrigin(subsystem.name))
    return `its url ${subsystem.origin} is not the fixed port of the contract, so the owner starts it`;
  return null;
}

/** The members of the pod, in the order of `subsystems.json`, and the listed subsystems it leaves out. */
export function planPod(listed: readonly ListedSubsystem[]): PodPlan {
  const plan: PodPlan = { members: [], skipped: [] };
  for (const subsystem of listed) {
    const reason = skipReason(subsystem);
    if (reason) plan.skipped.push({ name: subsystem.name, reason });
    else
      plan.members.push({
        name: subsystem.name,
        port: SUBSYSTEM_PORTS[subsystem.name],
      });
  }
  return plan;
}

/** One line `<name> <port>` for each member, the input of the loop in `make run`. */
export function podMemberLines(plan: PodPlan): string {
  return plan.members.map((m) => `${m.name} ${m.port}\n`).join("");
}

/** One line for each skipped subsystem, for the owner on stderr. */
export function podSkipLines(plan: PodPlan): string {
  return plan.skipped
    .map((s) => `pod: ${s.name} is not started: ${s.reason}\n`)
    .join("");
}
