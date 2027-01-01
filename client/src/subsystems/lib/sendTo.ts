import type {
  SendResult,
  SubsystemLanguage,
  SubsystemSend,
} from "@rbe/orgme-contract";
import type { SubsystemStatus } from "../../../../shared/src/kernel/types.ts";
import { api } from "../../core/lib/api.ts";
import { subsystemPagePath, subsystemTitle } from "./uiPackages.ts";

/**
 * The prop `sendTo` of the pages of `name` (rule 9 of rbe/orgme-contract,
 * ADR-0025 decision 14): set when `name` gives records (rule 15) and another
 * started subsystem takes them (rule 16). Otherwise `undefined`, and the page
 * shows no send button.
 */
export function sendToOf(
  name: string,
  subsystems: SubsystemStatus[],
  language: SubsystemLanguage,
): SubsystemSend | undefined {
  const source = subsystems.find((s) => s.name === name);
  if (source?.state !== "started" || !source.exports) return undefined;
  const targets = subsystems
    .filter((s) => s.name !== name && s.state === "started" && s.imports)
    .map((s) => ({
      name: s.name,
      title: subsystemTitle(s.name, language),
    }));
  if (targets.length === 0) return undefined;
  return {
    targets,
    send: (target, paths) => sendRecords(name, target, paths),
  };
}

/** Sends through the OrgMe server and turns each href into a page of OrgMe. */
async function sendRecords(
  from: string,
  to: string,
  paths: string[],
): Promise<SendResult> {
  const result = await api.subsystems.send(from, to, paths);
  return {
    sent: result.sent.map((record) => ({
      ...record,
      href: subsystemPagePath(to, record.href),
    })),
    problems: result.problems,
  };
}
