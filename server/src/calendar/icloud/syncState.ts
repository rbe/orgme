/**
 * The files of the sync in the data root (ADR-2027-01-01-rs6 rules 5 and 7):
 * `calendar/icloud.json` is the state, which nothing can calculate again, and
 * `calendar/icloud-dates.json` is the copy of the dates that OrgMe only shows.
 */

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type {
  ICloudCalendar,
  ICloudConflict,
  ICloudCounts,
  ICloudDate,
  ICloudProblem,
  SyncedEvent,
} from "../../../../shared/src/calendar/icloudTypes.ts";
import {
  isJsonArray,
  isJsonObject,
  readJsonFile,
  writeJsonFile,
} from "../../core/dataFile.ts";

/** The event at iCloud that belongs to an entry. */
export interface EventLink {
  url: string;
  calendar: string;
  uid: string;
  /** The event as both sides last had it. */
  event: SyncedEvent;
  /** The owner deleted the entry and emptied the recycle bin. */
  purged?: true;
}

export interface SyncState {
  /** Names the data root in the settings folder. */
  id: string;
  appleId: string;
  zone: string;
  calendars: ICloudCalendar[];
  selected: string[];
  target: string | null;
  lastSync: string | null;
  lastCounts: ICloudCounts;
  /** By the id of the entry. */
  links: Record<string, EventLink>;
  conflicts: ICloudConflict[];
  problems: ICloudProblem[];
}

const stateFile = (dataDir: string) =>
  path.join(dataDir, "calendar", "icloud.json");
const datesFile = (dataDir: string) =>
  path.join(dataDir, "calendar", "icloud-dates.json");

function isSyncState(value: unknown): boolean {
  return (
    isJsonObject(value) &&
    typeof value.id === "string" &&
    /^[0-9a-f-]{36}$/.test(value.id) &&
    typeof value.zone === "string" &&
    Array.isArray(value.calendars) &&
    Array.isArray(value.selected) &&
    Array.isArray(value.conflicts) &&
    Array.isArray(value.problems) &&
    isJsonObject(value.links)
  );
}

/** The state, or `null` before the first connection. */
export function readSyncState(dataDir: string): SyncState | null {
  return readJsonFile<SyncState | null>(stateFile(dataDir), null, isSyncState);
}

export function writeSyncState(dataDir: string, state: SyncState): void {
  fs.mkdirSync(path.dirname(stateFile(dataDir)), { recursive: true });
  writeJsonFile(stateFile(dataDir), state, isSyncState);
}

export function newSyncState(appleId: string, zone: string): SyncState {
  return {
    id: randomUUID(),
    appleId,
    zone,
    calendars: [],
    selected: [],
    target: null,
    lastSync: null,
    lastCounts: { toOrgMe: 0, toICloud: 0 },
    links: {},
    conflicts: [],
    problems: [],
  };
}

export function readShownDates(dataDir: string): ICloudDate[] {
  return readJsonFile<ICloudDate[]>(datesFile(dataDir), [], isJsonArray);
}

export function writeShownDates(dataDir: string, dates: ICloudDate[]): void {
  fs.mkdirSync(path.dirname(datesFile(dataDir)), { recursive: true });
  writeJsonFile(datesFile(dataDir), dates, isJsonArray);
}

/** The events that the owner deleted for good since the last sync started. */
const purgedEntries = new Set<string>();

export const purgedEntryIds = (): string[] => [...purgedEntries];

export const wasPurged = (entryId: string) => purgedEntries.has(entryId);

export const forgetPurgedEntries = () => purgedEntries.clear();

/**
 * Keeps in the state that the owner deleted an event for good. Without it the
 * next sync would see a missing entry and bring the event back (rule 9).
 */
export function rememberPurgedEvent(dataDir: string, entryId: string): void {
  const state = readSyncState(dataDir);
  // A sync that runs now holds its own copy of the state.
  purgedEntries.add(entryId);
  const link = state?.links[entryId];
  if (!state || !link) return;
  link.purged = true;
  writeSyncState(dataDir, state);
}
