/**
 * Tool calls that wait for the owner's confirmation (ADR-0025 decision 12,
 * W-39). A subsystem tool with `external: true` does not run when the model
 * calls it: the assistant stores the call here and shows a dialog. Only
 * `POST /api/ai/actions/:id/confirm` runs it, once. The store lives in memory,
 * so a restart forgets every waiting call, and a call that waits longer than
 * `PENDING_ACTION_TTL_MS` is gone.
 */

import { randomUUID } from "crypto";
import type { ConfirmAction } from "../../../lib/ai-agent-client/index.ts";
import type { ToolAnswer } from "../subsystems/subsystemTools.ts";

/** How long a call waits for the owner's confirmation. */
export const PENDING_ACTION_TTL_MS = 10 * 60 * 1000;

interface PendingAction {
  view: ConfirmAction;
  run: () => Promise<ToolAnswer>;
  expires: number;
}

const pending = new Map<string, PendingAction>();

function dropExpired(now: number) {
  for (const [id, action] of pending)
    if (action.expires <= now) pending.delete(id);
}

/** Stores a call that `run` makes on confirmation, and answers what the dialog shows. */
export function addPendingAction(
  view: Omit<ConfirmAction, "id">,
  run: () => Promise<ToolAnswer>,
  now = Date.now(),
): ConfirmAction {
  dropExpired(now);
  const action = { ...view, id: randomUUID() };
  pending.set(action.id, {
    view: action,
    run,
    expires: now + PENDING_ACTION_TTL_MS,
  });
  return action;
}

/** Removes the call `id` and answers its run function, or `null` when it is unknown or expired. */
export function takePendingAction(
  id: string,
  now = Date.now(),
): (() => Promise<ToolAnswer>) | null {
  dropExpired(now);
  const action = pending.get(id);
  if (!action) return null;
  pending.delete(id);
  return action.run;
}

/** `example.org/watch` without its scheme; a download program accepts it as an address. */
const BARE_ADDRESS = /^(?:[\w-]+\.)+[a-z]{2,}(?::\d+)?\//i;

/** The host of `text` when it is a web address, otherwise `null`. */
function hostOf(text: string): string | null {
  const address = BARE_ADDRESS.test(text) ? `https://${text}` : text;
  try {
    const url = new URL(address);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.hostname
      : null;
  } catch {
    return null;
  }
}

/** Every string inside `value`, at any depth. */
function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(stringsIn);
}

/** The hosts of the web addresses among the values of `args`, also in lists and objects. */
export function hostsOfArguments(args: Record<string, unknown>): string[] {
  const hosts = stringsIn(args).map((text) => hostOf(text.trim()));
  return [...new Set(hosts.filter((host) => host !== null))];
}
