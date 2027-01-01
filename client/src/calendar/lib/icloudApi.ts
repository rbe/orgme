/**
 * The client of `/api/calendar/icloud` (ADR-2027-01-01-rs6). Errors carry the
 * German text of the server. Only `login` and `sync` reach iCloud, and only a
 * press of a button calls them (rule 1).
 */

import type {
  ICloudChoice,
  ICloudDate,
  ICloudStatus,
} from "../../../../shared/src/calendar/icloudTypes.ts";

const BASE = "/api/calendar/icloud";

export interface ICloudLogin {
  appleId: string;
  password: string;
  /** The zone of the browser, as `Europe/Berlin` (rule 11). */
  zone: string;
}

export interface ICloudCalendarChoice {
  selected: string[];
  target: string | null;
}

async function send<T>(
  method: string,
  url: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? res.statusText);
  }
  return res.json();
}

export const icloudApi = {
  status: () => send<ICloudStatus>("GET", ""),
  login: (login: ICloudLogin) => send<ICloudStatus>("PUT", "/login", login),
  logout: () => send<ICloudStatus>("DELETE", "/login"),
  choose: (choice: ICloudCalendarChoice) =>
    send<ICloudStatus>("PUT", "/calendars", choice),
  sync: (choices?: ICloudChoice[]) =>
    send<ICloudStatus>("POST", "/sync", choices ? { choices } : {}),
  dates: (from: string, to: string) =>
    send<ICloudDate[]>("GET", `/dates?from=${from}&to=${to}`),
};

export const ICLOUD_KEY = ["icloud"] as const;
export const ICLOUD_STATUS_KEY = ["icloud", "status"] as const;
export const ICLOUD_DATES_KEY = ["icloud", "dates"] as const;
export const ICLOUD_SYNC_KEY = ["icloud", "sync"] as const;
