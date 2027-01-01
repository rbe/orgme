/** What a sync does with one event (ADR-2027-01-01-rs6 rules 5 to 9). */

import type {
  ICloudChoice,
  SyncedEvent,
} from "../../../../shared/src/calendar/icloudTypes.ts";
import type { EventEntry } from "../../journal/eventEntries.ts";

export type RemoteVersion =
  | { kind: "event"; event: SyncedEvent }
  /** It is now a series or an invitation. */
  | { kind: "shown" }
  | { kind: "gone" };

export type SyncStep =
  /** Both sides are equal: only the state follows. */
  | "keep"
  /** The event at iCloud goes into the entry. */
  | "toEntry"
  /** The entry goes into the event at iCloud. */
  | "toICloud"
  /** The entry becomes a new event at iCloud. */
  | "createAtICloud"
  | "trashEntry"
  | "deleteAtICloud"
  /** The two no longer belong together. */
  | "forget"
  | "askOwner";

export interface SyncedPair {
  /** The event as both sides last had it, or `null` without a state. */
  base: SyncedEvent | null;
  /** The owner deleted the entry for good. */
  purged: boolean;
  entry: EventEntry;
  remote: RemoteVersion;
}

const TEXT_AND_START = ["title", "notes", "date", "time"] as const;

/** True when `entry` says the same as `event`. An unknown length says nothing. */
export function saysTheSame(entry: SyncedEvent, event: SyncedEvent): boolean {
  return (
    TEXT_AND_START.every((field) => entry[field] === event[field]) &&
    (entry.length === null || entry.length === event.length)
  );
}

export const isSame = (a: SyncedEvent, b: SyncedEvent) =>
  saysTheSame(a, b) && a.length === b.length;

function stepWithoutEvent({ base, entry }: SyncedPair): SyncStep {
  if (entry.kind !== "event" || !base) return "forget";
  return saysTheSame(entry.event, base) ? "trashEntry" : "askOwner";
}

function stepForEvent(
  { base, purged, entry }: SyncedPair,
  remote: SyncedEvent,
): SyncStep {
  if (entry.kind === "missing" && !purged) return "toEntry";
  if (entry.kind === "other") return "askOwner";
  const remoteIsAsBefore = base !== null && isSame(remote, base);
  if (entry.kind !== "event")
    return remoteIsAsBefore ? "deleteAtICloud" : "askOwner";
  if (base && saysTheSame(entry.event, base))
    return remoteIsAsBefore ? "keep" : "toEntry";
  if (saysTheSame(entry.event, remote)) return "keep";
  return remoteIsAsBefore ? "toICloud" : "askOwner";
}

export function decideStep(pair: SyncedPair): SyncStep {
  const { entry, remote } = pair;
  if (remote.kind === "event") return stepForEvent(pair, remote.event);
  if (remote.kind === "gone") return stepWithoutEvent(pair);
  return entry.kind === "event" ? "trashEntry" : "forget";
}

/** The step after the owner chose one version of a conflict (rule 8). */
export function chosenStep(
  { entry, remote }: SyncedPair,
  keep: ICloudChoice["keep"],
): SyncStep {
  const isAtICloud = remote.kind === "event";
  if (keep === "icloud") return isAtICloud ? "toEntry" : "trashEntry";
  if (entry.kind === "event") return isAtICloud ? "toICloud" : "createAtICloud";
  return isAtICloud ? "deleteAtICloud" : "forget";
}
