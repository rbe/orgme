// Calendar sync with iCloud (ADR-2027-01-01-rs6), shared between client and server.

/** An event as both sides have it. Date and time stand in the zone of the sync. */
export interface SyncedEvent {
  title: string;
  /** The text below the title. */
  notes: string;
  /** `YYYY-MM-DD` */
  date: string;
  /** `HH:MM`, and `00:00` for whole days. */
  time: string;
  /** `90m`, `2d`, or `null` when it is not known. */
  length: string | null;
}

export interface ICloudCalendar {
  url: string;
  name: string;
  canWrite: boolean;
}

/** What OrgMe has of an entry whose event at iCloud differs. */
export type OrgMeVersion =
  | { kind: "event"; event: SyncedEvent }
  /** The entry is now a note or a task. */
  | { kind: "other" }
  | { kind: "deleted" };

/** An event that both sides changed. The owner chooses one version. */
export interface ICloudConflict {
  entryId: string;
  /** Names the two versions. A choice holds only for them. */
  version: string;
  orgme: OrgMeVersion;
  /** `null` when iCloud does not have the event any more. */
  icloud: SyncedEvent | null;
}

export interface ICloudChoice {
  entryId: string;
  version: string;
  keep: "orgme" | "icloud";
}

/** Why one event or one calendar did not sync. */
export type ICloudProblemCode =
  /** iCloud does not allow the change. */
  | "refused"
  /** iCloud changed the event during the sync. */
  | "changed-meanwhile"
  /** A selected calendar is gone. */
  | "calendar-missing"
  /** The event at iCloud cannot be read. */
  | "unreadable"
  | "failed";

export interface ICloudProblem {
  code: ICloudProblemCode;
  /** The title of the event or the name of the calendar. */
  name: string;
}

/** How many events the last sync changed on each side. */
export interface ICloudCounts {
  toOrgMe: number;
  toICloud: number;
}

/** The answer of each route of `/api/calendar/icloud` but the dates. */
export interface ICloudStatus {
  connected: boolean;
  appleId: string | null;
  /** The zone of the times in the day files, as `Europe/Berlin`. */
  zone: string | null;
  calendars: ICloudCalendar[];
  /** The addresses of the calendars that a sync reads. */
  selected: string[];
  /** The calendar that gets the new events of OrgMe, or `null` for none. */
  target: string | null;
  lastSync: string | null;
  lastCounts: ICloudCounts;
  conflicts: ICloudConflict[];
  problems: ICloudProblem[];
}

/** One date of a series or an invitation, which OrgMe only shows. */
export interface ICloudDate {
  title: string;
  date: string;
  time: string;
  length: string | null;
  lastDay: string;
  location: string | null;
  calendar: string;
  reason: "series" | "invitation" | "calendar";
}
