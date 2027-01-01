/**
 * The forwarding route of the shell (ADR-0025 decision 4): the browser calls
 * `/api/subsystems/<name>/<path>`, and the OrgMe server calls `<path>` of
 * that subsystem with its token. The browser never gets the token.
 *
 * The route streams the request body with its length, because `corpus serve`
 * of rbe/emailtodisk answers 411 to a chunked body. It reads a body without a
 * length first, up to `MAX_UNSIZED_BODY` bytes. It streams the answer body.
 * It sits before `express.json()`, so a body reaches the subsystem with every
 * byte.
 */

import { pipeline, Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import type { Request, Response } from "express";
import type { ListedSubsystem } from "./subsystemList.ts";
import { pinnedDispatcher } from "./subsystemCertificate.ts";
import { authorizationHeader, readSubsystemToken } from "./subsystemToken.ts";

/** Request headers that reach the subsystem. Cookies, Origin, and the browser's Authorization do not. */
const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "content-type",
  "if-match",
  "if-none-match",
  // A player asks for a part of a file; Safari plays audio and video only so.
  "range",
];

/**
 * Answer headers that reach the browser. fetch decodes the body, so the
 * encoding and length stay behind. The policy headers come along because the
 * answer runs on the OrgMe origin: a mail must not get more rights there than
 * its subsystem gives it.
 */
const FORWARDED_ANSWER_HEADERS = [
  "accept-ranges",
  "cache-control",
  "content-disposition",
  "content-range",
  "content-security-policy",
  "content-type",
  "etag",
  "last-modified",
  "x-frame-options",
];

/** Content types that a browser can run as a document. */
const DOCUMENT_TYPE = /^\s*(text\/html|[^;]*\bxml|image\/svg)/i;

/** The policy of a document whose subsystem sends none: no script, no request, an origin of its own. */
const DOCUMENT_POLICY =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox";

/** How long OrgMe waits for the head of an answer of a subsystem. */
export const FORWARD_TIMEOUT_MS = 30_000;

/** The most bytes of a request body that comes without a Content-Length. */
export const MAX_UNSIZED_BODY = 10 * 1024 * 1024;

/**
 * The URL of `pathAndQuery` below the origin and the path of `entry`, or
 * `null` when it would leave them, as `//other.host/` or `/../` does.
 */
export function targetUrl(
  entry: Pick<ListedSubsystem, "origin" | "path">,
  pathAndQuery: string,
): URL | null {
  const prefix = entry.path ?? "";
  const relative = prefix + "/" + pathAndQuery.replace(/^\/+/, "");
  let url: URL;
  try {
    url = new URL(relative, entry.origin);
  } catch {
    return null;
  }
  if (url.origin !== entry.origin) return null;
  if (prefix !== "" && !url.pathname.startsWith(`${prefix}/`)) return null;
  return url;
}

function requestHeaders(
  req: Request,
  token: string | null,
): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = req.headers[name];
    if (typeof value === "string") headers[name] = value;
  }
  return { ...headers, ...authorizationHeader(token) };
}

/** The bytes of a body without a length, or `null` when it is over the limit. */
async function unsizedBody(req: Request): Promise<Buffer | null> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    parts.push(part as Buffer);
    size += (part as Buffer).length;
    if (size > MAX_UNSIZED_BODY) return null;
  }
  return Buffer.concat(parts);
}

/** The fetch options of a body that goes on as a stream with the length the client named. */
function sizedBody(req: Request, length: string): object {
  return {
    body: Readable.toWeb(req),
    duplex: "half",
    headers: { "content-length": length },
  };
}

/** The fetch options for the body of `req`, or `null` when it is over the limit. */
async function bodyOptions(
  req: Request,
): Promise<{ body?: unknown; headers?: Record<string, string> } | null> {
  if (req.method === "GET" || req.method === "HEAD") return {};
  const length = req.headers["content-length"];
  if (length !== undefined && Number(length) > 0) return sizedBody(req, length);
  const body = await unsizedBody(req);
  return body === null ? null : { body };
}

function copyAnswerHeaders(answer: globalThis.Response, res: Response): void {
  for (const name of FORWARDED_ANSWER_HEADERS) {
    const value = answer.headers.get(name);
    if (value !== null) res.setHeader(name, value);
  }
  res.setHeader("X-Content-Type-Options", "nosniff");
  const isDocument = DOCUMENT_TYPE.test(
    answer.headers.get("content-type") ?? "",
  );
  if (isDocument && !answer.headers.has("content-security-policy"))
    res.setHeader("Content-Security-Policy", DOCUMENT_POLICY);
}

function sendAnswer(answer: globalThis.Response, res: Response): void {
  res.status(answer.status);
  copyAnswerHeaders(answer, res);
  if (answer.body === null) {
    res.end();
    return;
  }
  const body = Readable.fromWeb(answer.body as NodeReadableStream);
  // pipeline ends the answer when the subsystem breaks off mid-body; a bare
  // pipe would leave the read error unhandled and stop the OrgMe server.
  pipeline(body, res, () => {});
}

/** Where a request goes, with what, and what the browser reads when nothing answers. */
export interface ForwardTarget {
  url: URL;
  token: string | null;
  /** `null` when the program has written no certificate, so it has not started. */
  dispatcher: object | null;
  notStarted: string;
  /** What the browser reads when the answer takes longer than `timeoutMs`; else `notStarted`. */
  tooSlow?: string;
  /** The limit for the head of the answer. The body may take longer, such as a recording. */
  timeoutMs: number;
  /** Ends the request before the head of the answer; then nothing is sent to `res`. */
  stop?: AbortSignal;
  /** The body, when the caller has read it already. */
  body?: Buffer;
}

/** Sends the request `req` to `target` with its token, and the answer to `res`. */
export async function forwardRequest(
  target: ForwardTarget,
  req: Request,
  res: Response,
): Promise<void> {
  if (target.dispatcher === null) {
    res.status(502).json({ error: target.notStarted });
    return;
  }
  const body = target.body ? { body: target.body } : await bodyOptions(req);
  if (body === null) {
    res.status(413).json({ error: "Die Anfrage ist zu groß" });
    return;
  }
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), target.timeoutMs);
  let answer: globalThis.Response;
  try {
    answer = await fetch(target.url, {
      method: req.method,
      ...body,
      headers: { ...requestHeaders(req, target.token), ...body.headers },
      redirect: "manual",
      signal: target.stop
        ? AbortSignal.any([timeout.signal, target.stop])
        : timeout.signal,
      dispatcher: target.dispatcher,
    } as RequestInit);
  } catch {
    if (target.stop?.aborted) return;
    if (timeout.signal.aborted && target.tooSlow)
      res.status(504).json({ error: target.tooSlow });
    else res.status(502).json({ error: target.notStarted });
    return;
  } finally {
    clearTimeout(timer);
  }
  sendAnswer(answer, res);
}

/** Calls `pathAndQuery` of `entry` for the request `req`, and sends its answer to `res`. */
export async function forwardToSubsystem(
  dataRoot: string,
  entry: ListedSubsystem,
  pathAndQuery: string,
  req: Request,
  res: Response,
  timeoutMs = FORWARD_TIMEOUT_MS,
): Promise<void> {
  const url = targetUrl(entry, pathAndQuery);
  if (url === null) {
    res.status(400).json({ error: "Ungültiger Pfad für das Subsystem" });
    return;
  }
  const target = {
    url,
    token: readSubsystemToken(dataRoot, entry.name),
    dispatcher: pinnedDispatcher(dataRoot, entry.name),
    notStarted: `Das Subsystem ${entry.name} ist nicht gestartet`,
    timeoutMs,
  };
  await forwardRequest(target, req, res);
}
