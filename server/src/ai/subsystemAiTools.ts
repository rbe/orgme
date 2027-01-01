/**
 * The tools of the subsystems as LangChain tools for the assistant and `/mcp`
 * (ADR-0025 decision 10, ADR-0024 decision 2, W-39). Each tool of
 * `GET /tools` (rule 17 of rbe/orgme-contract) becomes one tool named
 * `<subsystem>_<name>`, with the input schema of the subsystem.
 *
 * A tool with `external: true` reaches a host outside the machine. The
 * assistant does not run it: it stores the call and shows a dialog
 * (`onConfirm`), and only the owner's „Ausführen“ runs it. `/mcp` has no
 * dialog, so it gets no external tool (owner, 2026-12-20).
 */

import { tool } from "@langchain/core/tools";
import { z } from "zod";
import type { ToolKind } from "@rbe/orgme-contract";
import type { ConfirmAction } from "../../../lib/ai-agent-client/index.ts";
import {
  callSubsystemTool,
  type SubsystemTool,
} from "../subsystems/subsystemTools.ts";
import { refusedInvoiceTemplate } from "../invoices/aiTools.ts";
import { addPendingAction, hostsOfArguments } from "./pendingActions.ts";

/** The text the model gets when a call waits for the owner. */
export const WAITING_FOR_OWNER =
  "Diese Aktion wartet auf die Bestätigung des Besitzers im Dialog. Sie läuft erst nach „Ausführen“. Rufe das Werkzeug nicht noch einmal auf; sage dem Besitzer, dass er bestätigen muss.";

/** The name of a subsystem tool in the assistant and in `/mcp`. */
export function subsystemToolName({ entry, tool }: SubsystemTool): string {
  return `${entry.name}_${tool.name}`;
}

export interface SubsystemAiToolOptions {
  /** Shows the dialog of a waiting call. Without it, no external tool is built. */
  onConfirm?: (action: ConfirmAction) => void;
}

function descriptionOf(item: SubsystemTool): string {
  const confirm = item.tool.external
    ? " Läuft erst, wenn der Besitzer im Dialog bestätigt."
    : "";
  return `[${item.entry.name}] ${item.tool.description}${confirm}`;
}

/** The zod schema of a JSON Schema of rule 17, or `null` when zod cannot read it. */
function inputSchemaOf(item: SubsystemTool): z.ZodType | null {
  try {
    return z.fromJSONSchema(item.tool.input as never);
  } catch (e) {
    console.error(
      `[subsystem-tools] ${subsystemToolName(item)} has an input schema that OrgMe cannot read: ${(e as Error).message}`,
    );
    return null;
  }
}

function runsNow(
  dataRoot: string,
  item: SubsystemTool,
  items: readonly SubsystemTool[],
) {
  return async (args: unknown) => {
    const values = (args ?? {}) as Record<string, unknown>;
    return (
      refusedInvoiceTemplate(item, values, items) ??
      (await callSubsystemTool(dataRoot, item, values)).text
    );
  };
}

/** The hosts that the dialog names: those of the tool, then those of the addresses among the arguments. */
function hostsOfCall(
  item: SubsystemTool,
  values: Record<string, unknown>,
): string[] {
  return [
    ...new Set([...(item.tool.hosts ?? []), ...hostsOfArguments(values)]),
  ];
}

function waitsForOwner(
  dataRoot: string,
  item: SubsystemTool,
  onConfirm: (action: ConfirmAction) => void,
) {
  return async (args: unknown) => {
    const values = (args ?? {}) as Record<string, unknown>;
    const action = addPendingAction(
      {
        subsystem: item.entry.name,
        tool: subsystemToolName(item),
        description: item.tool.description,
        args: values,
        hosts: hostsOfCall(item, values),
      },
      () => callSubsystemTool(dataRoot, item, values),
    );
    onConfirm(action);
    return WAITING_FOR_OWNER;
  };
}

/** One LangChain tool for each subsystem tool, in the order of `items`. */
export function createSubsystemAiTools(
  dataRoot: string,
  items: readonly SubsystemTool[],
  { onConfirm }: SubsystemAiToolOptions = {},
) {
  return items.flatMap((item) => {
    if (item.tool.external && !onConfirm) return [];
    const schema = inputSchemaOf(item);
    if (schema === null) return [];
    const run =
      item.tool.external && onConfirm
        ? waitsForOwner(dataRoot, item, onConfirm)
        : runsNow(dataRoot, item, items);
    return [
      tool(run, {
        name: subsystemToolName(item),
        description: descriptionOf(item),
        schema: schema as z.ZodObject,
      }),
    ];
  });
}

/** The kind of each subsystem tool by its name, for the MCP annotations. */
export function subsystemToolKinds(
  items: readonly SubsystemTool[],
): Map<string, ToolKind> {
  return new Map(
    items.map((item) => [subsystemToolName(item), item.tool.kind]),
  );
}
