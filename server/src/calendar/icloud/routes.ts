/**
 * `/api/calendar/icloud` (ADR-2027-01-01-rs6). Only `PUT /login` and
 * `POST /sync` reach iCloud, and only a button of the owner calls them.
 */

import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { z } from "zod";
import type { ICloudStatus } from "../../../../shared/src/calendar/icloudTypes.ts";
import { isDateKey } from "../../../../shared/src/kernel/dateKey.ts";
import { getSettings } from "../../settings/settings.ts";
import { createICloudClient } from "./icloudClient.ts";
import { ICloudError } from "./icloudError.ts";
import { ICLOUD, type CalendarServer } from "./icloudFetch.ts";
import {
  deleteLogin,
  readLogin,
  settingsFolder,
  writeLogin,
} from "./loginFile.ts";
import { runSync } from "./runSync.ts";
import {
  newSyncState,
  readShownDates,
  readSyncState,
  writeShownDates,
  writeSyncState,
  type SyncState,
} from "./syncState.ts";
import { isTimeZone } from "./zonedTime.ts";

const loginBody = z.object({
  appleId: z.string().trim().min(3).max(254),
  password: z.string().trim().min(1).max(200),
  zone: z.string().max(100).refine(isTimeZone),
});

const calendarsBody = z.object({
  selected: z.array(z.string().max(2000)).max(200),
  target: z.string().max(2000).nullable(),
});

const syncBody = z.object({
  choices: z
    .array(
      z.object({
        entryId: z.string().max(100),
        version: z.string().max(100),
        keep: z.enum(["orgme", "icloud"]),
      }),
    )
    .max(1000)
    .default([]),
});

interface ICloudOptions {
  server?: CalendarServer;
  /** The folder of the password. */
  folder?: string;
}

function bodyOf<T>(schema: z.ZodType<T>, body: unknown, message: string): T {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) throw new ICloudError(message, 400);
  return parsed.data;
}

/** Express 4 does not catch a rejected promise. */
const handle =
  (work: (req: Request, res: Response) => Promise<unknown> | unknown) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await work(req, res));
    } catch (err) {
      next(err);
    }
  };

export function createICloudRouter({
  server = ICLOUD,
  folder = settingsFolder(),
}: ICloudOptions = {}): Router {
  const router = Router();
  let isBusy = false;

  const dataDir = () => getSettings().dataDir;

  /** The state and the password. Another Apple ID in the state is no connection. */
  function connection() {
    const state = readSyncState(dataDir());
    const login = state && readLogin(folder, state.id);
    return state && login?.appleId === state.appleId ? { state, login } : null;
  }

  function connected(): {
    state: SyncState;
    login: NonNullable<ReturnType<typeof readLogin>>;
  } {
    const found = connection();
    if (!found)
      throw new ICloudError(
        "OrgMe ist nicht mit iCloud verbunden — bitte in den Einstellungen verbinden",
        409,
      );
    return found;
  }

  function status(): ICloudStatus {
    const state = readSyncState(dataDir());
    const isConnected = connection() !== null;
    return {
      connected: isConnected,
      appleId: isConnected ? (state?.appleId ?? null) : null,
      zone: state?.zone ?? null,
      calendars: isConnected ? (state?.calendars ?? []) : [],
      selected: state?.selected ?? [],
      target: state?.target ?? null,
      lastSync: state?.lastSync ?? null,
      lastCounts: state?.lastCounts ?? { toOrgMe: 0, toICloud: 0 },
      conflicts: isConnected ? (state?.conflicts ?? []) : [],
      problems: isConnected ? (state?.problems ?? []) : [],
    };
  }

  /** Only one change of the state at a time (rule 10). */
  async function alone(work: () => Promise<void>): Promise<ICloudStatus> {
    if (isBusy)
      throw new ICloudError("Der Abgleich läuft schon — bitte warten", 409);
    isBusy = true;
    try {
      await work();
    } finally {
      isBusy = false;
    }
    return status();
  }

  async function connect(body: unknown): Promise<void> {
    const { appleId, password, zone } = bodyOf(
      loginBody,
      body,
      "Apple-ID und app-spezifisches Passwort müssen angegeben sein",
    );
    const login = { appleId, password };
    const calendars = await createICloudClient(login, server).calendars();
    const before = readSyncState(dataDir());
    const state = before ?? newSyncState(appleId, zone);
    const urls = calendars.map(({ url }) => url);
    const selected = state.selected.filter((url) => urls.includes(url));
    const target = selected.find((url) => url === state.target) ?? null;
    const next = { ...state, appleId, calendars, selected, target };
    writeSyncState(dataDir(), next);
    writeLogin(folder, state.id, login);
  }

  async function disconnect(): Promise<void> {
    const state = readSyncState(dataDir());
    if (!state) return;
    deleteLogin(folder, state.id);
    writeShownDates(dataDir(), []);
    writeSyncState(dataDir(), { ...state, conflicts: [], problems: [] });
  }

  async function chooseCalendars(body: unknown): Promise<void> {
    const wrong = "Die Auswahl der Kalender ist ungültig";
    const { selected, target } = bodyOf(calendarsBody, body, wrong);
    const { state } = connected();
    const isKnown = (url: string) =>
      state.calendars.some((calendar) => calendar.url === url);
    const takesEvents = state.calendars.some(
      ({ url, canWrite }) => url === target && canWrite,
    );
    const isTargetValid =
      target === null || (takesEvents && selected.includes(target));
    if (!selected.every(isKnown) || !isTargetValid)
      throw new ICloudError(wrong, 400);
    const unique = [...new Set(selected)];
    writeSyncState(dataDir(), { ...state, selected: unique, target });
  }

  async function sync(body: unknown): Promise<void> {
    const wrong = "Die Auswahl der Fassung ist ungültig";
    const { choices } = bodyOf(syncBody, body, wrong);
    const { state, login } = connected();
    const client = createICloudClient(login, server);
    await runSync(dataDir(), state, client, choices);
  }

  router.get("/", handle(status));
  router.put(
    "/login",
    handle((req) => alone(() => connect(req.body))),
  );
  router.delete(
    "/login",
    handle(() => alone(disconnect)),
  );
  router.put(
    "/calendars",
    handle((req) => alone(() => chooseCalendars(req.body))),
  );
  router.post(
    "/sync",
    handle((req) => alone(() => sync(req.body))),
  );
  router.get(
    "/dates",
    handle((req) => {
      const { from, to } = req.query;
      if (!isDateKey(from) || !isDateKey(to))
        throw new ICloudError(
          "from und to müssen Daten sein (YYYY-MM-DD)",
          400,
        );
      return readShownDates(dataDir())
        .filter((d) => d.date <= to && d.lastDay >= from)
        .sort((a, b) =>
          `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`),
        );
    }),
  );
  return router;
}
