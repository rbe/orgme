/**
 * The subsystems that OrgMe shows as its shell (ADR-0025).
 */

/**
 * State of a listed subsystem, as `GET /api/subsystems` reports it.
 *
 * - `started`: `GET /health` answered `200` with the body of the contract.
 * - `not-started`: no answer on the address of the subsystem.
 * - `error`: an answer that is not the health of the contract, such as `401`
 *   for a wrong token. `detail` says which.
 */
export type SubsystemState = "started" | "not-started" | "error";

export interface SubsystemStatus {
  /** One of the names of the contract (rbe/orgme-contract ADR-0001 rule 8). */
  name: string;
  state: SubsystemState;
  /** `version` of the health body when `state` is `started`, otherwise `null`. */
  version: string | null;
  /** German text for the owner when `state` is `error`, otherwise `null`. */
  detail: string | null;
  /** German text that says how the owner starts the subsystem. */
  startHint: string;
  /** True when the subsystem has started and its health says `"export": true` (rule 15 of rbe/orgme-contract). */
  exports: boolean;
  /** True when the subsystem has started and its health says `"import": true` (rule 16). */
  imports: boolean;
  /** True when the subsystem has started and its health says `"tools": true` (rule 17). */
  tools: boolean;
}

/** Body of `GET /api/subsystems`. */
export interface SubsystemList {
  subsystems: SubsystemStatus[];
}

/**
 * One hit of the search of a subsystem (rbe/orgme-contract ADR-0001 rule
 * 13). `href` is relative to the mount place of the UI package of
 * `subsystem`, such as `transcripts?path=a.txt`.
 */
export interface SubsystemSearchHit {
  subsystem: string;
  title: string;
  text: string;
  href: string;
}

/** A subsystem that announces search, but whose search did not answer as the contract says. */
export interface SubsystemSearchProblem {
  subsystem: string;
  /** German text for the owner. */
  detail: string;
}

/** Body of `GET /api/subsystems/search?q=`. */
export interface SubsystemSearchResult {
  hits: SubsystemSearchHit[];
  problems: SubsystemSearchProblem[];
}

/**
 * One person of a subsystem that links to a person of OrgMe (rule 19 of
 * rbe/orgme-contract). An empty `href` is the first page of the UI package.
 */
export interface SubsystemLinkedPerson {
  subsystem: string;
  title: string;
  text: string;
  href: string;
}

/** Body of `GET /api/subsystems/persons?id=`. */
export interface SubsystemPersonsResult {
  persons: SubsystemLinkedPerson[];
  /** A subsystem that announces persons, but whose answer is not what the contract says. */
  problems: SubsystemSearchProblem[];
}

/** One record of a subsystem on a day of the OrgMe timeline (rule 14 of rbe/orgme-contract). */
export interface SubsystemTimelineItem {
  subsystem: string;
  /** The day of the record, as YYYY-MM-DD. */
  date: string;
  title: string;
  text: string;
  href: string;
}

/** Body of `GET /api/subsystems/timeline?from=&to=`. */
export interface SubsystemTimelineResult {
  items: SubsystemTimelineItem[];
  /** A subsystem that announces a timeline, but whose timeline did not answer as the contract says. */
  problems: SubsystemSearchProblem[];
}

/** Body of `POST /api/subsystems/send`: the records of `from` to hand to `to` (rules 15 and 16). */
export interface SubsystemSendRequest {
  from: string;
  to: string;
  /** The `path` of `GET /export` of each record, as the pages of the UI package of `from` name it. */
  paths: string[];
}

/** One record that arrived. `href` is the page of the new record, relative to the mount place of the UI package of the target. */
export interface SubsystemSentRecord {
  path: string;
  title: string;
  href: string;
}

/** One record that did not arrive, with a German text for the owner. */
export interface SubsystemSendProblem {
  path: string;
  detail: string;
}

/** Answer of `POST /api/subsystems/send`. */
export interface SubsystemSendResult {
  sent: SubsystemSentRecord[];
  problems: SubsystemSendProblem[];
}
