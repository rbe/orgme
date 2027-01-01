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
/** Some thousand events with their notes stay far below it. */
const MAX_ANSWER_BYTES = 50_000_000;

function authorizationOf({ appleId, password }: ICloudLogin): string {
  const pair = Buffer.from(`${appleId}:${password}`, "utf8");
  return `Basic ${pair.toString("base64")}`;
}

async function sendOnce(url: URL, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (cause) {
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
  if (Number(response.headers.get("content-length")) > MAX_ANSWER_BYTES)
    throw new ICloudError("Die Antwort von iCloud ist zu groß", 502);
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
      const response = await sendOnce(url, { ...init, headers });
      refuseBadAnswer(response);
      const next = redirectOf(response, url);
      if (!next) return response;
      await response.body?.cancel();
      url = next;
    }
    throw new ICloudError("iCloud leitet zu oft weiter", 502);
  };
}
