/**
 * Prints the members of the OrgMe pod for `make run` (ADR-0025 decision 8).
 *
 * stdout: one line `<name> <port>` for each subsystem the pod starts.
 * stderr: one line for each listed subsystem it leaves out.
 * A `subsystems.json` with another shape ends with status 1 and names the file.
 *
 * The image ships this file as `dist/pod-plan.cjs`. It reads the data root as
 * the server does: `--data-dir`, else `ORGME_DATADIR`.
 */

import { resolveOrgMeDataDir } from "../core/orgMeBootstrapRoot.ts";
import { podMemberLines, podSkipLines, planPod } from "./podPlan.ts";
import { readSubsystemList } from "./subsystemList.ts";

function printPodPlan(): void {
  const plan = planPod(readSubsystemList(resolveOrgMeDataDir()));
  process.stderr.write(podSkipLines(plan));
  process.stdout.write(podMemberLines(plan));
}

try {
  printPodPlan();
} catch (err) {
  process.stderr.write(
    `pod: ${err instanceof Error ? err.message : String(err)}\n`,
  );
  process.exitCode = 1;
}
