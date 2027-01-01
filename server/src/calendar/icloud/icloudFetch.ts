/**
 * The only way to iCloud (ADR-2027-01-01-rs6 rule 2). The password goes with
 * each request, so each address is checked before the request leaves, also the
 * one that a redirect names.
 */

import { ICloudError } from "./icloudError.ts";

export interface ICloudLogin {
  appleId: string;
  password: string;
}

/** The server of the calendars. Only a test names another one than iCloud. */
export interface CalendarServer {
  url: string;
  allows: (url: URL) => boolean;
}

export const ICLOUD: CalendarServer = {
  url: "https://caldav.icloud.com/",
  allows: ({ protocol, hostname, port }) =>
    protocol === "https:" &&
    port === "" &&
    (hostname === "icloud.com" || hostname.endsWith(".icloud.com")),
};

const TIMEOUT_MS = 60_000;
const MAX_REDIRECTS = 5;
/** Each list of CalDAV ends with this element. */
const END_OF_LIST = /<[^<>]*multistatus[^<>]*>\s*$/i;
/** Some thousand events with their notes stay far below it. */
const MAX_ANSWER_BYTES = 50_000_000;

function authorizationOf({ appleId, password }: ICloudLogin): string {
  const pair = Buffer.from(`${appleId}:${password}`, "utf8");
  return `Basic ${pair.toString("base64")}`;
}

async function sendOnce(
  url: URL,
  init: RequestInit,
  limit: number,
): Promise<Response> {
  try {
    const response = await fetch(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return await readWithinLimit(response, limit);
  } catch (cause) {
    if (cause instanceof ICloudError) throw cause;
    throw new ICloudError(
      "iCloud antwortet nicht — bitte die Internetverbindung prüfen und noch einmal abgleichen",
      502,
      { cause },
    );
  }
}

function refuseBadAnswer(response: Response): void {
  if (response.status === 401)
    throw new ICloudError(
      "iCloud lehnt die Anmeldung ab — bitte die Apple-ID und das app-spezifische Passwort prüfen",
      502,
    );
  if (response.status === 429 || response.status >= 500)
    throw new ICloudError(
      `iCloud ist gerade gestört (Status ${response.status}) — bitte später noch einmal abgleichen`,
      502,
    );
}

/** The answer with its whole body, which is read only up to the limit. */
async function readWithinLimit(
  response: Response,
  limit: number,
): Promise<Response> {
  if (!response.body) return response;
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body as AsyncIterable<Uint8Array>) {
    size += part.length;
    if (size > limit)
      throw new ICloudError("Die Antwort von iCloud ist zu groß", 502);
    parts.push(part);
  }
  const { status, statusText, headers } = response;
  const body = size > 0 ? Buffer.concat(parts) : null;
  // tsdav reads a cut list as a short one, and events would seem to be gone.
  if (status === 207 && !END_OF_LIST.test(String(body?.subarray(-200))))
    throw new ICloudError(
      "Die Antwort von iCloud ist unvollständig — bitte noch einmal abgleichen",
      502,
    );
  return new Response(body, { status, statusText, headers });
}

/** For the log, without the address, because it can name an event. */
function logRefusal(method: string, { ok, status }: Response): void {
  // 404 and 410 only say that an event is gone.
  if (!ok && status !== 404 && status !== 410)
    console.error(`[icloud] ${method} was answered with ${status}`);
}

/** The address of a redirect, or `null` when the answer is none. */
function redirectOf(response: Response, from: URL): URL | null {
  const location = response.headers.get("location");
  if (response.status < 300 || response.status > 399 || !location) return null;
  return new URL(location, from);
}

/** A `fetch` that signs in and that reaches only the addresses of `server`. */
export function icloudFetch(
  login: ICloudLogin,
  server: CalendarServer,
  maxBytes = MAX_ANSWER_BYTES,
): typeof fetch {
  return async (input, init = {}) => {
    const headers = new Headers(init.headers);
    headers.set("authorization", authorizationOf(login));
    let url = new URL(input instanceof Request ? input.url : input);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!server.allows(url))
        throw new ICloudError(
          "iCloud verweist auf eine fremde Adresse. OrgMe hat nichts dorthin gesendet",
          502,
        );
      const response = await sendOnce(url, { ...init, headers }, maxBytes);
      const next = redirectOf(response, url);
      if (!next) logRefusal(init.method ?? "GET", response);
      refuseBadAnswer(response);
      if (!next) return response;
      url = next;
    }
    throw new ICloudError("iCloud leitet zu oft weiter", 502);
  };
}
