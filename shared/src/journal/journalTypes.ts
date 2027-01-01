// Journal / entities / settings — shared between client and server.

export type EntityType = "person" | "topic";
export type EntryType = "note" | "task" | "event";
export type Priority = "high" | "medium" | "low";
export type Complexity = "high" | "medium" | "low";
export type TaskStatus = "open" | "ongoing" | "finished";

export interface Entity {
  id: string;
  type: EntityType;
  name: string;
  created_at: string;
  updated_at: string;
  deleted: number;
  file_path: string;
}

/** How many entries name an entity. A deleted entry does not count. */
export interface EntityCounts {
  entries: number;
  /** Every task that is not finished. */
  openTasks: number;
  finishedTasks: number;
}

/** The answer of `GET /api/entities/:id`. */
export interface CountedEntity extends Entity {
  counts: EntityCounts;
}

export interface Entry {
  id: string;
  date: string;
  time: string | null;
  type: EntryType;
  content: string;
  status: TaskStatus;
  priority: Priority | null;
  complexity: Complexity | null;
  deadline: string | null;
  follow_up: string | null;
  /** The repeat rule of a task, as `1m` or `1m@31` (ADR-2027-01-01-6ey). */
  repeat: string | null;
  /** The length of an event, as `90m` or `2d` (ADR-2027-01-01-rs6 rule 4). */
  duration: string | null;
  /** The last day of an event that is longer than its first day. */
  last_day: string | null;
  /** The place of an event, from iCloud. */
  location: string | null;
  deleted: number;
  created_at: string;
  updated_at: string;
  file_path: string;
  entities: (Entity & { role: "mention" | "assignee" })[];
}

export interface MCPServerConfig {
  name: string;
  transport: "stdio" | "sse" | "http";
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  enabled: boolean;
  presetId?: string;
}

export interface AppSettings {
  /** Resolved server data root; from `ORGME_DATADIR`, `--data-dir`, or default `~/Documents/OrgMe`. Not user-writable. */
  dataDir: string;
  meName: string;
  meId: string;
  /** The assistant asks a thinking model for its thinking. */
  aiThinking: boolean;
  /** The capture bar asks the AI for the type, day and time of a new entry. */
  aiCaptureClassify: boolean;
  /** Per subsystem name: the assistant and `/mcp` get its tools (W-39). Only `true` entries come back. */
  aiSubsystemTools: Record<string, boolean>;
  mcpServers: MCPServerConfig[];
}

export interface CalendarEvent extends Omit<Entry, "entities"> {
  entities: { name: string; type: EntityType; role: string }[];
}
