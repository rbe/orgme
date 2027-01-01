/**
 * Tool calls that wait for the owner's confirmation (ADR-0025 decision 12,
 * W-39). A subsystem tool with `external: true` does not run when the model
 * calls it: the assistant stores the call here and shows a dialog. Only
 * `POST /api/ai/actions/:id/confirm` runs it, once. The store lives in memory,
 * so a restart forgets every waiting call, and a call that waits longer than
 * `PENDING_ACTION_TTL_MS` is gone. A tool of the AI service waits here too, but
 * inside the answer: `waitForOwner` tells the tool what the owner said.
 */

import { randomUUID } from "crypto";
import type { ConfirmAction } from "../../../lib/ai-agent-client/index.ts";
import type { ToolAnswer } from "../subsystems/subsystemTools.ts";

/** How long a call waits for the owner's confirmation. */
export const PENDING_ACTION_TTL_MS = 10 * 60 * 1000;

interface PendingAction {
  view: ConfirmAction;
  run: () => Promise<ToolAnswer>;
  /** Tells a tool that waits inside the answer that the call is gone. */
  onGone?: (answer: "cancelled" | "expired") => void;
  expires: number;
}

const pending = new Map<string, PendingAction>();

function dropExpired(now: number) {
  for (const [id, action] of pending)
    if (action.expires <= now) {
      pending.delete(id);
      action.onGone?.("expired");
    }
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

/** „Abbrechen“: forgets the call `id`, so it never runs. */
export function cancelPendingAction(id: string): void {
  const action = pending.get(id);
  pending.delete(id);
  action?.onGone?.("cancelled");
}

/** What the owner said to a call that waits inside the answer. */
export type OwnerAnswer = "confirmed" | "cancelled" | "expired";

export interface WaitForOwner {
  /** Shows the dialog. */
  onConfirm: (action: ConfirmAction) => void;
  /** Ends the wait when the owner stops the answer. */
  signal: AbortSignal;
  ttlMs?: number;
}

/**
 * Shows the dialog of a call and resolves with the answer of the owner. It
 * rejects when `signal` ends the answer, and the call can then not run any more.
 */
export function waitForOwner(
  view: Omit<ConfirmAction, "id" | "inAnswer">,
  { onConfirm, signal, ttlMs = PENDING_ACTION_TTL_MS }: WaitForOwner,
): Promise<OwnerAnswer> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason as Error);
      return;
    }
    const forget = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stopped);
      pending.delete(action.id);
    };
    const end = (answer: OwnerAnswer) => {
      forget();
      resolve(answer);
    };
    const stopped = () => {
      forget();
      reject(signal.reason as Error);
    };
    const action = { ...view, inAnswer: true, id: randomUUID() };
    pending.set(action.id, {
      view: action,
      run: async () => {
        end("confirmed");
        return { status: 200, text: "" };
      },
      onGone: end,
      expires: Date.now() + ttlMs,
    });
    const timer = setTimeout(() => end("expired"), ttlMs);
    signal.addEventListener("abort", stopped);
    onConfirm(action);
  });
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
