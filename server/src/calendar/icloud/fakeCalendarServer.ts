/** A small CalDAV server in memory for the tests. It asks for a login as iCloud does. */

import http from "node:http";
import type { AddressInfo } from "node:net";
import type { CalendarServer } from "./icloudFetch.ts";

interface StoredEvent {
  ics: string;
  version: number;
  /** Outside the time range that the sync asks for. */
  isOutside?: boolean;
}

export const FAKE_LOGIN = {
  appleId: "test@example.org",
  password: "abcd-efgh",
};

const XML_HEAD =
  '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">';

function answerFor(href: string, props: string): string {
  return `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
}

const escapeXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export class FakeCalendarServer {
  /** By calendar name: the calendar is writable or not. */
  readonly calendars = new Map<string, { canWrite: boolean }>();
  /** By path, as `/home/privat/a.ics`. */
  readonly events = new Map<string, StoredEvent>();
  /** `METHOD path` of each request. */
  readonly requests: string[] = [];
  /** Runs before a write, as a change from a phone in between. */
  beforeWrite: (path: string) => void = () => {};
  /** Runs when a request arrives, before its answer. */
  onRequest: (method: string, path: string) => Promise<void> | void = () => {};
  /** The server does not know the search by UID. */
  isSearchRefused = false;
  onReport: (body: string) => void = () => {};
  /** The body of each REPORT answer, when a test needs a broken one. */
  brokenReport: string | null = null;
  /** The status for a request, instead of the normal answer. */
  failWith: (method: string, path: string) => number | null = () => null;
  private readonly http = http.createServer((req, res) =>
    this.answer(req, res),
  );

  async start(): Promise<CalendarServer> {
    await new Promise<void>((done) =>
      this.http.listen(0, "127.0.0.1", () => done()),
    );
    const { port } = this.http.address() as AddressInfo;
    const host = `127.0.0.1:${port}`;
    return { url: `http://${host}/`, allows: (url) => url.host === host };
  }

  stop(): void {
    this.http.close();
  }

  put(path: string, ics: string, more: Partial<StoredEvent> = {}): void {
    const version = (this.events.get(path)?.version ?? 0) + 1;
    this.events.set(path, { ics, version, ...more });
  }

  get writes(): string[] {
    return this.requests.filter((r) => /^(PUT|DELETE) /.test(r));
  }

  private async answer(req: http.IncomingMessage, res: http.ServerResponse) {
    const { method = "", url: path = "/" } = req;
    this.requests.push(`${method} ${path}`);
    let body = "";
    for await (const chunk of req) body += chunk;
    const { appleId, password } = FAKE_LOGIN;
    const wanted = Buffer.from(`${appleId}:${password}`).toString("base64");
    if (req.headers.authorization !== `Basic ${wanted}`)
      return res.writeHead(401).end();
    await this.onRequest(method, path);
    const failure = this.failWith(method, path);
    if (failure) return res.writeHead(failure).end();
    if (method === "PROPFIND") return this.sendXml(res, this.findProps(path));
    if (this.isSearchRefused && body.includes("text-match"))
      return res.writeHead(403).end();
    if (method === "REPORT" && this.brokenReport) {
      res.writeHead(207, { "content-type": "application/xml" });
      return res.end(this.brokenReport);
    }
    if (method === "REPORT") return this.sendXml(res, this.report(path, body));
    if (method === "GET") return this.sendEvent(res, path);
    return this.write(req, res, body);
  }

  private sendXml(res: http.ServerResponse, answers: string): void {
    res.writeHead(207, { "content-type": "application/xml" });
    res.end(`${XML_HEAD}${answers}</d:multistatus>`);
  }

  private findProps(path: string): string {
    if (path === "/")
      return answerFor(
        path,
        "<d:current-user-principal><d:href>/me/</d:href></d:current-user-principal>",
      );
    if (path === "/me/")
      return answerFor(
        path,
        "<c:calendar-home-set><d:href>/home/</d:href></c:calendar-home-set>",
      );
    const home = answerFor("/home/", "<d:resourcetype/>");
    const calendars = [...this.calendars].map(([name, { canWrite }]) =>
      answerFor(
        `/home/${name}/`,
        `<d:displayname>${name}</d:displayname><d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:current-user-privilege-set><d:privilege><d:read/></d:privilege>${canWrite ? "<d:privilege><d:write/></d:privilege>" : ""}</d:current-user-privilege-set><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>`,
      ),
    );
    const tasks = answerFor(
      "/home/tasks/",
      '<d:displayname>Erinnerungen</d:displayname><d:resourcetype><c:calendar/></d:resourcetype><c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set>',
    );
    return [home, ...calendars, tasks].join("");
  }

  private report(path: string, body: string): string {
    this.onReport(body);
    const isMultiget = body.includes("calendar-multiget");
    const uid = /<[^>]*text-match[^>]*>([^<]*)</.exec(body)?.[1];
    return [...this.events]
      .filter(([url, { ics, isOutside }]) =>
        isMultiget
          ? body.includes(`>${url}<`)
          : url.startsWith(path) &&
            (uid ? ics.includes(`UID:${uid}\r\n`) : !isOutside),
      )
      .map(([url, { ics, version }]) =>
        answerFor(
          url,
          `<d:getetag>"${version}"</d:getetag>${isMultiget ? `<c:calendar-data>${escapeXml(ics)}</c:calendar-data>` : ""}`,
        ),
      )
      .join("");
  }

  private sendEvent(res: http.ServerResponse, path: string): void {
    const event = this.events.get(path);
    if (!event) return void res.writeHead(404).end();
    res.writeHead(200, { etag: `"${event.version}"` }).end(event.ics);
  }

  private write(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    body: string,
  ): void {
    const path = req.url ?? "";
    this.beforeWrite(path);
    const event = this.events.get(path);
    const { "if-match": wanted, "if-none-match": isNew } = req.headers;
    const isCurrent = isNew
      ? !event
      : event !== undefined && wanted === `"${event.version}"`;
    if (!isCurrent) return void res.writeHead(412).end();
    if (req.method === "DELETE") this.events.delete(path);
    else this.put(path, body);
    res.writeHead(204).end();
  }
}
