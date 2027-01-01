/**
 * One sync (ADR-2027-01-01-rs6). It reads the selected calendars, settles each
 * event with its entry, and then sends the new events of OrgMe.
 */

import { createHash } from "node:crypto";
import { v5 as uuidv5 } from "uuid";
import type {
  ICloudCalendar,
  ICloudChoice,
  ICloudDate,
  ICloudProblemCode,
  OrgMeVersion,
  SyncedEvent,
} from "../../../../shared/src/calendar/icloudTypes.ts";
import { lastDayOf } from "../../../../shared/src/journal/eventLength.ts";
import { addDaysToKey } from "../../../../shared/src/kernel/dateKey.ts";
import {
  eventEntryIds,
  readEventEntry,
  trashEventEntry,
  writeEventEntry,
  type EventEntry,
} from "../../journal/eventEntries.ts";
import {
  chosenStep,
  decideStep,
  saysTheSame,
  type RemoteVersion,
  type SyncedPair,
  type SyncStep,
} from "./decideSync.ts";
import type { ICloudClient, RemoteFile, WriteResult } from "./icloudClient.ts";
import { ICloudError } from "./icloudError.ts";
import {
  changedEventIcs,
  newEventIcs,
  readEvent,
  shownDatesOf,
  type DayRange,
  type ReadEvent,
} from "./icsEvent.ts";
import {
  readSyncState,
  writeShownDates,
  writeSyncState,
  type EventLink,
  type SyncState,
} from "./syncState.ts";
import { instantOf, wallTimeOf } from "./zonedTime.ts";

const DAYS_BACK = 30;
const DAYS_AHEAD = 365;
/** Any fixed UUID: the id of an entry from iCloud comes from it and the address. */
const ENTRY_NAMESPACE = "0d9a1c9e-6a53-4f0f-9a86-2f3c7d5b8e10";

/** An event at iCloud, read, with the calendar that it is in. */
interface RemoteEvent {
  file: RemoteFile;
  calendar: ICloudCalendar;
  read: ReadEvent;
}

type SingleRemote = RemoteEvent & { read: { kind: "single" } };

/** One event of both sides while the sync settles it. */
interface Pair extends SyncedPair {
  entryId: string;
  /** Missing when the event is gone. */
  at?: RemoteEvent;
}

function isSingle(remote: RemoteEvent): remote is SingleRemote {
  // What iCloud does not let OrgMe change is only shown (rule 5).
  return remote.read.kind === "single" && remote.calendar.canWrite;
}

function versionOf(remote: RemoteEvent | undefined): RemoteVersion {
  if (!remote) return { kind: "gone" };
  return isSingle(remote)
    ? { kind: "event", event: remote.read.event }
    : { kind: "shown" };
}

/** Names the two versions of a pair, so a button holds only for them. */
function pairVersion({ entry, at }: Pair): string {
  const both = JSON.stringify([entry, at?.file.etag, at?.read]);
  return createHash("sha256").update(both).digest("hex");
}

/** An entry that the owner deleted for good is missing in its file. */
function orgmeVersion(entry: EventEntry): OrgMeVersion {
  return entry.kind === "missing" ? { kind: "deleted" } : entry;
}

const titleOf = ({ read }: RemoteEvent) =>
  read.kind === "single" ? read.event.title : read.title;

class CalendarSync {
  private readonly range: DayRange;
  private readonly today: string;
  private readonly dates: ICloudDate[] = [];
  private readonly settled = new Set<string>();

  constructor(
    private readonly dataDir: string,
    private readonly state: SyncState,
    private readonly client: ICloudClient,
    private readonly choices: ICloudChoice[],
    now: Date,
  ) {
    this.today = wallTimeOf(now, state.zone).date;
    this.range = {
      from: addDaysToKey(this.today, -DAYS_BACK),
      to: addDaysToKey(this.today, DAYS_AHEAD),
    };
  }

  async run(now: Date): Promise<void> {
    const { state } = this;
    state.conflicts = [];
    state.problems = [];
    state.lastCounts = { toOrgMe: 0, toICloud: 0 };
    const calendars = this.selectedCalendars(await this.client.calendars());
    const remotes = await this.readCalendars(calendars);
    this.followMovedEvents(remotes);
    for (const remote of remotes) await this.settleRemote(remote);
    await this.settleAbsentEvents(calendars);
    await this.sendNewEvents(calendars);
    writeShownDates(this.dataDir, this.dates);
    state.lastSync = now.toISOString();
    this.save();
  }

  private save(): void {
    this.takePurgedEvents();
    writeSyncState(this.dataDir, this.state);
  }

  /** The owner can empty the recycle bin while a sync waits for iCloud. */
  private takePurgedEvents(): void {
    const stored = readSyncState(this.dataDir)?.links ?? {};
    for (const [entryId, { purged }] of Object.entries(stored)) {
      const link = this.state.links[entryId];
      if (purged && link && readEventEntry(entryId).kind === "missing")
        link.purged = true;
    }
  }

  private report(code: ICloudProblemCode, name: string): void {
    this.state.problems.push({ code, name });
  }

  /** Takes the calendars that iCloud has now, and names a selected one that is gone. */
  private selectedCalendars(calendars: ICloudCalendar[]): ICloudCalendar[] {
    const { state } = this;
    const isSelected = ({ url }: ICloudCalendar) =>
      state.selected.includes(url);
    const missing = state.calendars.filter(
      (known) =>
        isSelected(known) && !calendars.some(({ url }) => url === known.url),
    );
    for (const { name } of missing) this.report("calendar-missing", name);
    // It stays listed, so each sync names it until the owner selects anew.
    state.calendars = [...calendars, ...missing];
    return calendars.filter(isSelected);
  }

  // ── Read ──────────────────────────────────────────────────────────────────

  private async readCalendars(
    calendars: ICloudCalendar[],
  ): Promise<RemoteEvent[]> {
    const { zone } = this.state;
    const from = instantOf({ date: this.range.from, time: "00:00" }, zone);
    const end = addDaysToKey(this.range.to, 1);
    const to = instantOf({ date: end, time: "00:00" }, zone);
    const remotes: RemoteEvent[] = [];
    for (const calendar of calendars)
      for (const file of await this.client.events(calendar.url, from, to)) {
        const remote = this.readFile(file, calendar);
        if (remote) remotes.push(remote);
      }
    return remotes;
  }

  /** Reads one event. One that cannot be read stays as it is on both sides. */
  private readFile(
    file: RemoteFile,
    calendar: ICloudCalendar,
  ): RemoteEvent | null {
    try {
      const read = readEvent(file.ics, this.state.zone);
      const remote = { file, calendar, read };
      if (!isSingle(remote)) this.showDates(remote);
      return remote;
    } catch {
      const linked = this.linkedId(file.url);
      if (linked) this.settled.add(linked);
      const title = linked && this.state.links[linked].event.title;
      this.report("unreadable", title || calendar.name);
      return null;
    }
  }

  private showDates({ file, calendar, read }: RemoteEvent): void {
    const reason = read.kind === "shown" ? read.reason : "calendar";
    for (const date of shownDatesOf(file.ics, this.range, this.state.zone))
      this.dates.push({ ...date, calendar: calendar.name, reason });
  }

  // ── Pairs ─────────────────────────────────────────────────────────────────

  private linkedId(url: string): string | undefined {
    const links = Object.entries(this.state.links);
    return links.find(([, link]) => link.url === url)?.[0];
  }

  /** An event that moved to another calendar has a new address and its old UID. */
  private followMovedEvents(remotes: RemoteEvent[]): void {
    const singles = remotes.filter(isSingle);
    const urls = new Set(remotes.map(({ file }) => file.url));
    for (const link of Object.values(this.state.links)) {
      if (urls.has(link.url)) continue;
      const moved = singles.find(
        ({ file, read }) =>
          read.uid === link.uid && this.linkedId(file.url) === undefined,
      );
      if (!moved) continue;
      link.url = moved.file.url;
      link.calendar = moved.calendar.url;
    }
  }

  /** The entry of an event. The UID of an event from OrgMe is the id of its entry. */
  private entryIdOf({ file, read }: RemoteEvent): string {
    const linked = this.linkedId(file.url);
    if (linked) return linked;
    const isOwn =
      read.kind === "single" && readEventEntry(read.uid).kind !== "missing";
    return isOwn && !this.state.links[read.uid]
      ? read.uid
      : uuidv5(file.url, ENTRY_NAMESPACE);
  }

  private async settleRemote(remote: RemoteEvent): Promise<void> {
    if (!isSingle(remote) && !this.linkedId(remote.file.url)) return;
    await this.guard(titleOf(remote), () =>
      this.settle(this.entryIdOf(remote), remote),
    );
  }

  /** A linked event that the read of its calendar did not give. */
  private async settleAbsentEvents(calendars: ICloudCalendar[]): Promise<void> {
    for (const [entryId, link] of Object.entries(this.state.links)) {
      const calendar = calendars.find(({ url }) => url === link.calendar);
      if (this.settled.has(entryId) || !calendar) continue;
      await this.guard(link.event.title, async () => {
        if (this.isPastAndUnchanged(entryId, link)) return;
        const file = await this.client.event(link.url);
        const remote = file && this.readFile(file, calendar);
        if (file && !remote) return;
        await this.settle(entryId, remote ?? undefined);
      });
    }
  }

  private isPastAndUnchanged(entryId: string, link: EventLink): boolean {
    const { date, time, length } = link.event;
    const entry = readEventEntry(entryId);
    return (
      lastDayOf(date, time, length) < this.range.from &&
      (entry.kind === "missing" ||
        (entry.kind === "event" && saysTheSame(entry.event, link.event))) &&
      !link.purged
    );
  }

  /** One event that fails does not stop the others. A failed connection does. */
  private async guard(name: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (err) {
      if (err instanceof ICloudError) throw err;
      // The name of the error only: its text can quote the event.
      const kind = err instanceof Error ? err.name : typeof err;
      console.error(`[icloud] One event did not sync: ${kind}`);
      this.report("failed", name);
    }
  }

  private async settle(entryId: string, at?: RemoteEvent): Promise<void> {
    this.settled.add(entryId);
    const link = this.state.links[entryId];
    const pair: Pair = {
      entryId,
      at,
      base: link?.event ?? null,
      purged: link?.purged === true,
      entry: readEventEntry(entryId),
      remote: versionOf(at),
    };
    await this.take(this.stepOf(pair), pair);
    this.save();
  }

  private stepOf(pair: Pair): SyncStep {
    const step = decideStep(pair);
    if (step !== "askOwner") return step;
    const version = pairVersion(pair);
    const choice = this.choices.find(
      (c) => c.entryId === pair.entryId && c.version === version,
    );
    return choice ? chosenStep(pair, choice.keep) : step;
  }

  // ── Steps ─────────────────────────────────────────────────────────────────

  private async take(step: SyncStep, pair: Pair): Promise<void> {
    const { entryId, entry, at } = pair;
    const { links, lastCounts } = this.state;
    if (step === "askOwner") return this.ask(pair);
    if (step === "forget") return void delete links[entryId];
    if (step === "trashEntry") {
      trashEventEntry(entryId);
      lastCounts.toOrgMe++;
      return void delete links[entryId];
    }
    if (step === "createAtICloud" && entry.kind === "event")
      return this.create(entryId, entry.event, links[entryId].calendar);
    if (!at || !isSingle(at)) return;
    if (step === "deleteAtICloud") return this.deleteEvent(entryId, at);
    if (step === "toICloud" && entry.kind === "event")
      return this.changeEvent(entryId, at, entry.event);
    if (step === "toEntry") {
      writeEventEntry(entryId, at.read.event, at.read.location);
      lastCounts.toOrgMe++;
    }
    if (step === "keep" && entry.kind === "event")
      this.followLocation(entryId, entry, at.read.location);
    this.link(entryId, at);
  }

  /** The place is no part of the comparison, because OrgMe never changes it. */
  private followLocation(
    entryId: string,
    entry: Extract<EventEntry, { kind: "event" }>,
    location: string | null,
  ): void {
    if (entry.location !== location)
      writeEventEntry(entryId, entry.event, location);
  }

  private ask(pair: Pair): void {
    this.state.conflicts.push({
      entryId: pair.entryId,
      version: pairVersion(pair),
      orgme: orgmeVersion(pair.entry),
      icloud: pair.remote.kind === "event" ? pair.remote.event : null,
    });
  }

  private link(entryId: string, at: SingleRemote): void {
    this.state.links[entryId] = {
      url: at.file.url,
      calendar: at.calendar.url,
      uid: at.read.uid,
      event: at.read.event,
    };
  }

  /** True when iCloud took the write. Else the result names the event. */
  private accepted(result: WriteResult, title: string): boolean {
    if (result === "done") this.state.lastCounts.toICloud++;
    else
      this.report(
        result === "changed" ? "changed-meanwhile" : "refused",
        title,
      );
    return result === "done";
  }

  private async deleteEvent(entryId: string, at: SingleRemote): Promise<void> {
    const result = await this.client.remove(at.file);
    if (this.accepted(result, at.read.event.title))
      delete this.state.links[entryId];
  }

  private async changeEvent(
    entryId: string,
    at: SingleRemote,
    event: SyncedEvent,
  ): Promise<void> {
    const { zone } = this.state;
    const ics = changedEventIcs(at.file.ics, at.read.event, event, zone);
    const result = await this.client.replace(at.file, ics);
    if (!this.accepted(result, event.title)) return;
    this.linkSent(entryId, at.file.url, at.calendar.url, at.read.uid, ics);
  }

  /** The state holds what OrgMe sent, so a later difference is a change. */
  private linkSent(
    entryId: string,
    url: string,
    calendar: string,
    uid: string,
    ics: string,
  ): void {
    const read = readEvent(ics, this.state.zone);
    if (read.kind !== "single") return;
    this.state.links[entryId] = { url, calendar, uid, event: read.event };
  }

  private async create(
    entryId: string,
    event: SyncedEvent,
    calendar: string,
  ): Promise<void> {
    const folder = calendar.endsWith("/") ? calendar : `${calendar}/`;
    const url = new URL(`${encodeURIComponent(entryId)}.ics`, folder).href;
    const ics = newEventIcs(entryId, event, this.state.zone);
    const result = await this.client.create(url, ics);
    if (this.accepted(result, event.title))
      this.linkSent(entryId, url, calendar, entryId, ics);
  }

  // ── New events of OrgMe ───────────────────────────────────────────────────

  private async sendNewEvents(calendars: ICloudCalendar[]): Promise<void> {
    const { target, links } = this.state;
    const calendar = calendars.find(({ url }) => url === target);
    if (!calendar?.canWrite) return;
    for (const entryId of eventEntryIds(this.today, this.range.to)) {
      if (links[entryId] || this.settled.has(entryId)) continue;
      const entry = readEventEntry(entryId);
      if (entry.kind !== "event") continue;
      await this.guard(entry.event.title, () =>
        this.create(entryId, entry.event, calendar.url),
      );
      this.save();
    }
  }
}

export function runSync(
  dataDir: string,
  state: SyncState,
  client: ICloudClient,
  choices: ICloudChoice[],
  now = new Date(),
): Promise<void> {
  return new CalendarSync(dataDir, state, client, choices, now).run(now);
}
