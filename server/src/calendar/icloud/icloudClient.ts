/** The CalDAV requests of the sync, on `tsdav`. */

import { calendarQuery, fetchCalendarObjects, propfind } from "tsdav";
import { ICloudError } from "./icloudError.ts";
import {
  icloudFetch,
  type CalendarServer,
  type ICloudLogin,
} from "./icloudFetch.ts";
import type { ICloudCalendar } from "../../../../shared/src/calendar/icloudTypes.ts";

/** One event as iCloud stores it. */
export interface RemoteFile {
  url: string;
  /** The version. A write names it, so iCloud refuses it after a change. */
  etag: string;
  ics: string;
}

/** What iCloud said to a write. `changed`: the event has another version. */
export type WriteResult = "done" | "changed" | "refused";

type DavResponses = Awaited<ReturnType<typeof propfind>>;

/** How many events one request reads. */
const READ_BATCH = 100;
/** One event stands at most at so many addresses of a calendar. */
const MAX_COPIES = 10;
/** Matches no event, so iCloud refuses a write without a known version. */
const NO_VERSION = '""';

function unexpectedAnswer(): ICloudError {
  return new ICloudError(
    "iCloud hat unerwartet geantwortet — bitte später noch einmal abgleichen",
    502,
  );
}

/** An error of tsdav quotes the answer, and so the events. It stays out of the log. */
async function plainFailure<T>(
  answer: Promise<T>,
  failure: () => Error = unexpectedAnswer,
): Promise<T> {
  try {
    return await answer;
  } catch (err) {
    throw err instanceof ICloudError ? err : failure();
  }
}

/** An XML element of an answer, as tsdav reads it. */
type Element = Record<string, unknown>;

const isElement = (value: unknown): value is Element =>
  typeof value === "object" && value !== null;

function childOf(value: unknown, name: string): unknown {
  return isElement(value) ? value[name] : undefined;
}

function childrenOf(value: unknown, name: string): unknown[] {
  const child = childOf(value, name);
  if (child === undefined) return [];
  return Array.isArray(child) ? child : [child];
}

function textOf(value: unknown): string {
  const text = childOf(value, "_cdata") ?? childOf(value, "_text") ?? value;
  return typeof text === "string" || typeof text === "number"
    ? String(text)
    : "";
}

/** The address in `name` of the first answer, which is the one of the asked address. */
function firstHref(responses: DavResponses, name: string): string {
  const props = responses[0]?.ok ? responses[0].props : undefined;
  const href = textOf(childOf(childOf(props, name), "href"));
  if (!href) throw unexpectedAnswer();
  return href;
}

function isCalendarOfEvents(props: Element): boolean {
  if (!Object.hasOwn(props.resourcetype ?? {}, "calendar")) return false;
  const components = childrenOf(
    props.supportedCalendarComponentSet,
    "comp",
  ).map((comp) => childOf(childOf(comp, "_attributes") ?? comp, "name"));
  return components.length === 0 || components.includes("VEVENT");
}

const WRITE_PRIVILEGES = ["all", "write", "writeContent", "write-content"];

/** Without an answer about the rights, a write is tried and iCloud decides. */
function canWriteTo(props: Element): boolean {
  const privileges = childrenOf(
    props.currentUserPrivilegeSet,
    "privilege",
  ).flatMap((privilege) => Object.keys(privilege ?? {}));
  return (
    privileges.length === 0 ||
    privileges.some((name) => WRITE_PRIVILEGES.includes(name))
  );
}

function writeResultOf(response: Response): WriteResult {
  if (response.ok) return "done";
  if (response.status === 404 || response.status === 410) return "changed";
  if (response.status === 409 || response.status === 412) return "changed";
  return "refused";
}

export function createICloudClient(login: ICloudLogin, server: CalendarServer) {
  const fetch = icloudFetch(login, server);

  async function hrefOfProp(url: string, prop: string, name: string) {
    const responses = await plainFailure(
      propfind({
        url,
        props: { [prop]: {} },
        depth: "0",
        fetch,
      }),
    );
    return new URL(firstHref(responses, name), url).href;
  }

  async function write(method: "PUT" | "DELETE", url: string, init: object) {
    const response = await fetch(url, { method, ...init });
    return writeResultOf(response);
  }

  /** The address of each event in the time range. */
  async function eventUrls(calendar: string, from: Date, to: Date) {
    const stamp = (d: Date) =>
      `${d.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
    const range = { start: stamp(from), end: stamp(to) };
    return matchingUrls(calendar, { "time-range": { _attributes: range } });
  }

  async function matchingUrls(
    calendar: string,
    condition: object,
    failure: () => Error = unexpectedAnswer,
  ) {
    const events = { _attributes: { name: "VEVENT" }, ...condition };
    const filter = {
      _attributes: { name: "VCALENDAR" },
      "comp-filter": events,
    };
    const responses = await plainFailure(
      calendarQuery({
        url: calendar,
        props: { "d:getetag": {} },
        filters: [{ "comp-filter": filter }],
        depth: "1",
        fetch,
      }),
      failure,
    );
    // A failed read must not look like an empty calendar.
    if (responses.some((r) => !r.ok)) throw failure();
    return responses
      .filter((r) => r.href && r.props?.getetag !== undefined)
      .map((r) => new URL(r.href as string, calendar).href);
  }

  async function readBatch(calendar: string, objectUrls: string[]) {
    const objects = await plainFailure(
      fetchCalendarObjects({
        calendar: { url: calendar },
        objectUrls,
        urlFilter: () => true,
        fetch,
      }),
    );
    return objects.map(({ url, etag, data }) => ({
      url,
      etag: etag ?? "",
      ics: textOf(data),
    }));
  }

  return {
    async calendars(): Promise<ICloudCalendar[]> {
      const principal = await hrefOfProp(
        server.url,
        "d:current-user-principal",
        "currentUserPrincipal",
      );
      const home = await hrefOfProp(
        principal,
        "c:calendar-home-set",
        "calendarHomeSet",
      );
      const responses = await plainFailure(
        propfind({
          url: home,
          props: {
            "d:displayname": {},
            "d:resourcetype": {},
            "d:current-user-privilege-set": {},
            "c:supported-calendar-component-set": {},
          },
          depth: "1",
          fetch,
        }),
      );
      if (!responses[0]?.ok) throw unexpectedAnswer();
      return responses
        .filter((r) => r.href && r.props && isCalendarOfEvents(r.props))
        .map((r) => ({
          url: new URL(r.href as string, home).href,
          name: textOf(r.props?.displayname) || "Kalender",
          canWrite: canWriteTo(r.props ?? {}),
        }));
    },

    /** Each event of `calendar` that touches the time range, a series too. */
    async events(calendar: string, from: Date, to: Date) {
      const urls = await eventUrls(calendar, from, to);
      const files: RemoteFile[] = [];
      for (let at = 0; at < urls.length; at += READ_BATCH) {
        const batch = urls.slice(at, at + READ_BATCH);
        files.push(...(await readBatch(calendar, batch)));
      }
      return files;
    },

    /** The addresses in `calendar` of the event with this UID, at any time. */
    async urlsOfUid(calendar: string, uid: string): Promise<string[]> {
      // A refused search fails only the event that it is for.
      const failure = () => new Error("The search failed");
      const condition = {
        "prop-filter": {
          _attributes: { name: "UID" },
          "text-match": { _attributes: { collation: "i;octet" }, _text: uid },
        },
      };
      const urls = await matchingUrls(calendar, condition, failure);
      // A server that does not know the filter answers with each event.
      if (urls.length > MAX_COPIES) throw failure();
      return urls;
    },

    /** One event, or `null` when iCloud says that its address does not exist. */
    async event(url: string): Promise<RemoteFile | null> {
      const response = await fetch(url, {
        headers: { accept: "text/calendar" },
      });
      const ics = await response.text();
      if (response.status === 404 || response.status === 410) return null;
      // Only this event fails. The sync names it and goes on.
      if (!response.ok) throw new Error(`Status ${response.status}`);
      return { url, etag: response.headers.get("etag") ?? "", ics };
    },

    /** Writes a new event. `changed` when the address is taken. */
    create: (url: string, ics: string) =>
      write("PUT", url, {
        body: ics,
        headers: {
          "content-type": "text/calendar; charset=utf-8",
          "if-none-match": "*",
        },
      }),

    replace: ({ url, etag }: RemoteFile, ics: string) =>
      write("PUT", url, {
        body: ics,
        headers: {
          "content-type": "text/calendar; charset=utf-8",
          "if-match": etag || NO_VERSION,
        },
      }),

    remove: ({ url, etag }: RemoteFile) =>
      write("DELETE", url, { headers: { "if-match": etag || NO_VERSION } }),
  };
}

export type ICloudClient = ReturnType<typeof createICloudClient>;
