// id: ADR-2027-01-01-rs6
import { describe, expect, it } from "vitest";
import type { SyncedEvent } from "../../../../shared/src/calendar/icloudTypes.ts";
import type { EventEntry } from "../../journal/eventEntries.ts";
import {
  chosenStep,
  decideStep,
  type RemoteVersion,
  type SyncedPair,
} from "./decideSync.ts";

const named = (title: string, length: string | null = "60m"): SyncedEvent => ({
  title,
  notes: "",
  date: "2027-03-10",
  time: "10:00",
  length,
});
const entry = (title: string, length?: string | null): EventEntry => ({
  kind: "event",
  event: named(title, length),
  location: null,
});
const remote = (title: string): RemoteVersion => ({
  kind: "event",
  event: named(title),
});
const deleted: EventEntry = { kind: "deleted" };
const missing: EventEntry = { kind: "missing" };
const other: EventEntry = { kind: "other" };
const gone: RemoteVersion = { kind: "gone" };
const shown: RemoteVersion = { kind: "shown" };
const BASE = named("A");

describe("the step for an event that both sides had", () => {
  it.each<[string, EventEntry, RemoteVersion, string]>([
    ["nothing changed", entry("A"), remote("A"), "keep"],
    ["the entry has no length", entry("A", null), remote("A"), "keep"],
    ["iCloud changed it", entry("A"), remote("B"), "toEntry"],
    ["OrgMe changed it", entry("B"), remote("A"), "toICloud"],
    ["both made the same change", entry("B"), remote("B"), "keep"],
    ["both changed it", entry("B"), remote("C"), "askOwner"],
    ["iCloud deleted it", entry("A"), gone, "trashEntry"],
    ["OrgMe changed and iCloud deleted", entry("B"), gone, "askOwner"],
    ["OrgMe deleted it", deleted, remote("A"), "deleteAtICloud"],
    ["OrgMe deleted and iCloud changed", deleted, remote("B"), "askOwner"],
    ["both deleted it", deleted, gone, "forget"],
    ["the entry is missing", missing, remote("A"), "toEntry"],
    ["the entry is a note", other, remote("A"), "askOwner"],
    ["the entry is a note, iCloud deleted", other, gone, "forget"],
    ["it became a series", entry("B"), shown, "trashEntry"],
    ["it became a series, OrgMe deleted", deleted, shown, "forget"],
  ])("%s", (_name, entryNow, remoteNow, step) => {
    const pair: SyncedPair = {
      base: BASE,
      purged: false,
      entry: entryNow,
      remote: remoteNow,
    };
    expect(decideStep(pair)).toBe(step);
  });

  it("deletes at iCloud what the owner deleted for good", () => {
    const pair = { base: BASE, purged: true, entry: missing };
    expect(decideStep({ ...pair, remote: remote("A") })).toBe("deleteAtICloud");
    expect(decideStep({ ...pair, remote: remote("B") })).toBe("askOwner");
  });
});

describe("the step without a state", () => {
  it.each<[string, EventEntry, string]>([
    ["a new event", missing, "toEntry"],
    ["an equal entry", entry("A"), "keep"],
    ["a different entry", entry("B"), "askOwner"],
    ["a deleted entry", deleted, "askOwner"],
  ])("%s", (_name, entryNow, step) => {
    const pair = { base: null, purged: false, entry: entryNow };
    expect(decideStep({ ...pair, remote: remote("A") })).toBe(step);
  });
});

describe("the step after the choice of the owner", () => {
  it.each<[EventEntry, RemoteVersion, "orgme" | "icloud", string]>([
    [entry("B"), remote("C"), "orgme", "toICloud"],
    [entry("B"), remote("C"), "icloud", "toEntry"],
    [entry("B"), gone, "orgme", "createAtICloud"],
    [entry("B"), gone, "icloud", "trashEntry"],
    [deleted, remote("C"), "orgme", "deleteAtICloud"],
    [deleted, remote("C"), "icloud", "toEntry"],
    [other, remote("C"), "orgme", "deleteAtICloud"],
  ])("%j and %j: %s", (entryNow, remoteNow, keep, step) => {
    const pair = { base: BASE, purged: false, entry: entryNow };
    expect(chosenStep({ ...pair, remote: remoteNow }, keep)).toBe(step);
  });
});
