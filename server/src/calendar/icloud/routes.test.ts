// id: ADR-2027-01-01-rs6 ADR-2027-01-01-n4s
// id: ADR-0025
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { inspect } from "node:util";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ICloudDate,
  ICloudStatus,
} from "../../../../shared/src/calendar/icloudTypes.ts";
import type { Entry } from "../../../../shared/src/kernel/types.ts";
import { addDaysToKey } from "../../../../shared/src/kernel/dateKey.ts";
import { FAKE_LOGIN, FakeCalendarServer } from "./fakeCalendarServer.ts";

const ZONE = "Europe/Berlin";
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format();
const DAY = addDaysToKey(TODAY, 3);
const PAST = addDaysToKey(TODAY, -200);
const PRIVATE = "/home/privat/";

const stamp = (date: string, time = "") =>
  `${date.replaceAll("-", "")}${time && `T${time.replace(":", "")}00`}`;

/** An event at ten for one hour, as Apple writes it. */
function ics(title: string, date = DAY, more: string[] = []): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Test//Test//EN",
    "BEGIN:VEVENT",
    `UID:uid-${title}`,
    "DTSTAMP:20270101T000000Z",
    `DTSTART;TZID=${ZONE}:${stamp(date, "10:00")}`,
    `DTEND;TZID=${ZONE}:${stamp(date, "11:00")}`,
    `SUMMARY:${title}`,
    ...more,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

let root: string;
let folder: string;
let fake: FakeCalendarServer;
let app: Server;
let base: string;
let store: { flushPendingSave(): void };

async function call<T>(
  method: string,
  url: string,
  body?: unknown,
): Promise<{ status: number; body: T }> {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as T };
}

const icloud = (method: string, url = "", body?: unknown) =>
  call<ICloudStatus & { error?: string }>(
    method,
    `/api/calendar/icloud${url}`,
    body,
  );

const sync = async (choices: unknown[] = []) =>
  (await icloud("POST", "/sync", { choices })).body;

const entries = async (query = "") =>
  (await call<Entry[]>("GET", `/api/entries?type=event${query}`)).body;

const change = (id: string, body: object) =>
  call<Entry>("PUT", `/api/entries/${id}`, body);

async function addEvent(content: string, more: object = {}) {
  const body = { content, type: "event", date: DAY, time: "14:00", ...more };
  return (await call<Entry>("POST", "/api/entries", body)).body;
}

const calendarUrl = (status: ICloudStatus, name: string) =>
  status.calendars.find((c) => c.name === name)!.url;

async function connect(target: string | null = "privat") {
  const { body } = await icloud("PUT", "/login", {
    ...FAKE_LOGIN,
    zone: ZONE,
  });
  const selected = body.calendars.map(({ url }) => url);
  return icloud("PUT", "/calendars", {
    selected,
    target: target && calendarUrl(body, target),
  });
}

/** One event that both sides have. */
async function syncedEvent(): Promise<Entry> {
  fake.put(`${PRIVATE}a.ics`, ics("Zahnarzt", DAY, ["LOCATION:Bahnhof"]));
  await connect();
  await sync();
  return (await entries())[0];
}

const remoteText = (name = "a.ics") =>
  fake.events.get(`${PRIVATE}${name}`)?.ics;

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-icloud-"));
  folder = path.join(root, "settings");
  const dataDir = path.join(root, "data");
  fs.mkdirSync(path.join(dataDir, "journal"), { recursive: true });
  fake = new FakeCalendarServer();
  fake.calendars.set("privat", { canWrite: true });
  fake.calendars.set("feiertage", { canWrite: false });
  const server = await fake.start();

  vi.resetModules();
  const { initStore } = await import("../../core/store.ts");
  store = initStore(dataDir);
  const { entriesRouter } = await import("../../journal/routes.ts");
  const { createICloudRouter } = await import("./routes.ts");
  const { apiErrorHandler } = await import("../../core/errorHandler.ts");
  const web = express();
  web.use(express.json());
  web.use("/api/entries", entriesRouter);
  web.use("/api/calendar/icloud", createICloudRouter({ server, folder }));
  web.use(apiErrorHandler);
  app = await new Promise((done) => {
    const s = web.listen(0, "127.0.0.1", () => done(s));
  });
  base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});

afterEach(() => {
  app.close();
  fake.stop();
  store.flushPendingSave();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("the connection to iCloud", () => {
  it("lists the calendars of events after the login", async () => {
    const { status, body } = await connect();
    expect(status).toBe(200);
    expect(body).toMatchObject({
      connected: true,
      appleId: FAKE_LOGIN.appleId,
      zone: ZONE,
    });
    expect(
      body.calendars.map(({ name, canWrite }) => [name, canWrite]),
    ).toEqual([
      ["privat", true],
      ["feiertage", false],
    ]);
  });

  it("keeps the password outside the data root, for the owner only, and answers it nowhere", async () => {
    const { body } = await connect();
    const [file] = fs.readdirSync(folder);
    const mode = fs.statSync(path.join(folder, file)).mode & 0o777;
    expect(mode).toBe(0o600);
    const state = fs.readFileSync(
      path.join(root, "data/calendar/icloud.json"),
      "utf8",
    );
    for (const text of [JSON.stringify(body), state])
      expect(text).not.toContain(FAKE_LOGIN.password);
  });

  it("names a wrong password and stores nothing", async () => {
    const wrong = { ...FAKE_LOGIN, password: "falsch", zone: ZONE };
    const { status, body } = await icloud("PUT", "/login", wrong);
    expect(status).toBe(502);
    expect(body.error).toContain("lehnt die Anmeldung ab");
    expect(fs.existsSync(folder)).toBe(false);
  });

  it("calls iCloud for the login and the sync only", async () => {
    await connect();
    const before = fake.requests.length;
    await icloud("GET");
    await icloud("GET", `/dates?from=${TODAY}&to=${DAY}`);
    await icloud("DELETE", "/login");
    expect(fake.requests).toHaveLength(before);
  });

  it("deletes the password with „Trennen“ and keeps the entries", async () => {
    await syncedEvent();
    const { body } = await icloud("DELETE", "/login");
    expect(body.connected).toBe(false);
    expect(fs.readdirSync(folder)).toEqual([]);
    const copy = path.join(root, "data/calendar/icloud-dates.json");
    expect(fs.readFileSync(copy, "utf8")).toBe("[]");
    expect(await entries()).toHaveLength(1);
    expect((await icloud("POST", "/sync")).status).toBe(409);
  });

  it("refuses a target that cannot be written or is not selected", async () => {
    const { body } = await connect();
    const shared = calendarUrl(body, "feiertage");
    const own = calendarUrl(body, "privat");
    for (const choice of [
      { selected: [shared], target: shared },
      { selected: [shared], target: own },
      { selected: ["https://example.org/"], target: null },
    ])
      expect((await icloud("PUT", "/calendars", choice)).status).toBe(400);
  });

  it("runs one sync at a time", async () => {
    await connect();
    const answers = await Promise.all([
      icloud("POST", "/sync"),
      icloud("POST", "/sync"),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it("does not sync with an unreadable state, and keeps the file", async () => {
    await connect();
    const file = path.join(root, "data/calendar/icloud.json");
    fs.writeFileSync(file, "{ broken");
    const { status, body } = await icloud("POST", "/sync");
    expect(status).toBe(500);
    expect(body.error).toContain("calendar/icloud.json");
    expect(fs.readFileSync(file, "utf8")).toBe("{ broken");
  });
});

describe("an event of iCloud", () => {
  it("becomes an entry with time, length, and place, once", async () => {
    const entry = await syncedEvent();
    expect(entry).toMatchObject({
      content: "Zahnarzt",
      date: DAY,
      time: "10:00",
      duration: "60m",
      location: "Bahnhof",
    });
    expect((await sync()).lastCounts).toEqual({ toOrgMe: 0, toICloud: 0 });
    expect(await entries()).toHaveLength(1);
    expect(fake.writes).toEqual([]);
  });

  it("changes the entry and keeps its other fields", async () => {
    const entry = await syncedEvent();
    await change(entry.id, { priority: "high" });
    const next = addDaysToKey(DAY, 1);
    fake.put(`${PRIVATE}a.ics`, ics("Zahnarzt neu", next));
    await sync();
    expect(await entries()).toEqual([
      expect.objectContaining({
        id: entry.id,
        content: "Zahnarzt neu",
        date: next,
        priority: "high",
        location: null,
      }),
    ]);
  });

  it("goes to the recycle bin when it is deleted there", async () => {
    await syncedEvent();
    fake.events.delete(`${PRIVATE}a.ics`);
    expect((await sync()).lastCounts.toOrgMe).toBe(1);
    expect(await entries()).toEqual([]);
    expect(await entries("&deleted=1")).toHaveLength(1);
  });

  it("stays when only the time range leaves it out", async () => {
    await syncedEvent();
    fake.put(`${PRIVATE}a.ics`, ics("Zahnarzt", DAY), { isOutside: true });
    await sync();
    expect(await entries()).toHaveLength(1);
  });

  it("stays when iCloud fails, and the failure is named", async () => {
    await syncedEvent();
    fake.failWith = (method) => (method === "REPORT" ? 503 : null);
    const { status, body } = await icloud("POST", "/sync");
    expect(status).toBe(502);
    expect(body.error).toContain("503");
    expect(await entries()).toHaveLength(1);
  });

  it("keeps its entry when it moves to another calendar", async () => {
    const entry = await syncedEvent();
    const moved = remoteText()!;
    fake.calendars.set("arbeit", { canWrite: true });
    await connect();
    fake.events.delete(`${PRIVATE}a.ics`);
    fake.put("/home/arbeit/b.ics", moved);
    await sync();
    expect((await entries()).map(({ id }) => id)).toEqual([entry.id]);
  });

  it("is only shown as a series, an invitation, or in a calendar without writing", async () => {
    await connect();
    fake.put(`${PRIVATE}s.ics`, ics("Chor", DAY, ["RRULE:FREQ=DAILY;COUNT=3"]));
    fake.put(
      `${PRIVATE}i.ics`,
      ics("Besprechung", DAY, ["ATTENDEE:mailto:gast@example.org"]),
    );
    fake.put("/home/feiertage/f.ics", ics("Feiertag"));
    await sync();
    expect(await entries()).toEqual([]);
    const { body } = await call<ICloudDate[]>(
      "GET",
      `/api/calendar/icloud/dates?from=${DAY}&to=${addDaysToKey(DAY, 9)}`,
    );
    const shown = body.map(({ title, reason }) => `${title} ${reason}`).sort();
    expect(shown).toEqual([
      "Besprechung invitation",
      "Chor series",
      "Chor series",
      "Chor series",
      "Feiertag calendar",
    ]);
    expect(fake.writes).toEqual([]);
  });

  it("is never written once it is a series, also after a change in OrgMe", async () => {
    const entry = await syncedEvent();
    await change(entry.id, { content: "Zahnarzt geändert" });
    fake.put(
      `${PRIVATE}a.ics`,
      ics("Zahnarzt", DAY, ["RRULE:FREQ=WEEKLY;COUNT=2"]),
    );
    await sync();
    expect(fake.writes).toEqual([]);
    expect(await entries()).toEqual([]);
  });

  it("is named when it cannot be read, and the others go on", async () => {
    await connect();
    fake.put(`${PRIVATE}x.ics`, "kein Kalender");
    fake.put(`${PRIVATE}a.ics`, ics("Zahnarzt"));
    const { problems } = await sync();
    expect(problems).toEqual([{ code: "unreadable", name: "privat" }]);
    expect(await entries()).toHaveLength(1);
  });

  it("comes back when its entry is only missing in the file", async () => {
    const entry = await syncedEvent();
    const [year] = DAY.split("-");
    const file = path.join(root, "data/journal", year, `${DAY}.md`);
    fs.writeFileSync(file, `---\ndate: ${DAY}\n---\n`);
    await sync();
    expect(remoteText()).toBeDefined();
    expect(fs.readFileSync(file, "utf8")).toContain(entry.id);
  });
});

describe("an event of OrgMe", () => {
  it("goes to the chosen calendar, once", async () => {
    await connect();
    const entry = await addEvent("Kino\n\nReihe 7", { duration: "120m" });
    expect((await sync()).lastCounts).toEqual({ toOrgMe: 0, toICloud: 1 });
    await sync();
    expect(fake.writes).toEqual([`PUT ${PRIVATE}${entry.id}.ics`]);
    const text = remoteText(`${entry.id}.ics`)!;
    expect(text).toContain("SUMMARY:Kino");
    expect(text).toContain("DESCRIPTION:Reihe 7");
    expect(await entries()).toHaveLength(1);
  });

  it("stays in OrgMe without a chosen calendar, and when it is over", async () => {
    await connect(null);
    await addEvent("Kino");
    await sync();
    await connect();
    await addEvent("Alt", { date: PAST });
    await sync();
    expect(fake.writes).toHaveLength(1);
  });

  it("changes only what changed, and keeps the rest of the event", async () => {
    fake.put(
      `${PRIVATE}a.ics`,
      ics("Zahnarzt", DAY, ["X-TEST:bleibt", "DESCRIPTION:Karte"]),
    );
    await connect();
    await sync();
    const [entry] = await entries();
    await change(entry.id, { time: "12:30" });
    await sync();
    const text = remoteText()!;
    expect(text).toContain("X-TEST:bleibt");
    expect(text).toContain("DESCRIPTION:Karte");
    expect(text).toMatch(/DTSTART[^\r\n]*T(1230|1030|1130)00/);
    expect((await sync()).lastCounts).toEqual({ toOrgMe: 0, toICloud: 0 });
  });

  it("is deleted at iCloud, also after the recycle bin is empty", async () => {
    const entry = await syncedEvent();
    await call("DELETE", `/api/entries/${entry.id}`);
    await call("POST", `/api/entries/${entry.id}/purge`);
    await sync();
    expect(remoteText()).toBeUndefined();
    await sync();
    expect(await entries()).toEqual([]);
  });

  it("does not overwrite a change that comes during the sync", async () => {
    const entry = await syncedEvent();
    await change(entry.id, { content: "Von OrgMe" });
    fake.beforeWrite = () =>
      fake.put(`${PRIVATE}a.ics`, ics("Vom Telefon", DAY));
    const { problems } = await sync();
    expect(problems).toEqual([
      { code: "changed-meanwhile", name: "Von OrgMe" },
    ]);
    expect(remoteText()).toContain("Vom Telefon");
  });

  it("is named when iCloud refuses it, and the next one goes", async () => {
    await connect();
    const first = await addEvent("Erster");
    const second = await addEvent("Zweiter");
    fake.failWith = (method, url) =>
      method === "PUT" && url.includes(first.id) ? 403 : null;
    const { problems } = await sync();
    expect(problems).toEqual([{ code: "refused", name: "Erster" }]);
    expect(remoteText(`${second.id}.ics`)).toBeDefined();
  });

  it("makes no second event when OrgMe stopped after the write", async () => {
    await connect();
    const entry = await addEvent("Kino");
    const file = path.join(root, "data/calendar/icloud.json");
    const before = fs.readFileSync(file, "utf8");
    await sync();
    fs.writeFileSync(file, before);
    const { conflicts } = await sync();
    expect(conflicts).toEqual([]);
    expect(fake.events.size).toBe(1);
    expect((await entries()).map(({ id }) => id)).toEqual([entry.id]);
  });
});

describe("a sync that must not lose or double an event", () => {
  const dayFile = (date: string) =>
    path.join(root, "data/journal", date.slice(0, 4), `${date}.md`);
  const state = () => path.join(root, "data/calendar/icloud.json");
  const purge = async (id: string) => {
    await call("DELETE", `/api/entries/${id}`);
    await call("POST", `/api/entries/${id}/purge`);
  };

  it("does not write into the file of another day when a head is wrong", async () => {
    await syncedEvent();
    const next = addDaysToKey(DAY, 1);
    await addEvent("Notiz am Folgetag", { date: next, type: "note" });
    const other = fs.readFileSync(dayFile(next), "utf8");
    const text = fs.readFileSync(dayFile(DAY), "utf8");
    fs.writeFileSync(dayFile(DAY), text.replaceAll(DAY, next));
    fake.put(`${PRIVATE}a.ics`, ics("Zahnarzt neu"));
    const { problems } = await sync();
    expect(problems).toEqual([{ code: "failed", name: "Zahnarzt neu" }]);
    expect(fs.readFileSync(dayFile(next), "utf8")).toBe(other);
  });

  it("deletes an event at iCloud that the owner purged while the sync reads", async () => {
    const entry = await syncedEvent();
    fake.onRequest = async (method) => {
      if (method !== "REPORT") return;
      fake.onRequest = () => {};
      await purge(entry.id);
    };
    await sync();
    expect(remoteText()).toBeUndefined();
    expect(await entries()).toEqual([]);
  });

  it("deletes an event at iCloud that the owner purged while it was sent", async () => {
    await connect();
    const entry = await addEvent("Kino");
    fake.onRequest = async (method) => {
      if (method !== "PUT") return;
      fake.onRequest = () => {};
      await purge(entry.id);
    };
    await sync();
    await sync();
    expect(fake.events.size).toBe(0);
    expect(await entries()).toEqual([]);
  });

  it("deletes the event of a purged note at iCloud", async () => {
    const entry = await syncedEvent();
    await change(entry.id, { type: "note" });
    await purge(entry.id);
    await sync();
    expect(fake.events.size).toBe(0);
    expect(await entries()).toEqual([]);
  });

  it("names a new event in a day file with a wrong head, and sends the next one", async () => {
    await connect();
    await addEvent("Kino");
    const last = addDaysToKey(DAY, 2);
    const good = await addEvent("Theater", { date: last });
    const text = fs.readFileSync(dayFile(DAY), "utf8");
    const wrong = text.replaceAll(DAY, addDaysToKey(DAY, 1));
    fs.writeFileSync(dayFile(DAY), wrong);
    const { problems } = await sync();
    expect(problems).toEqual([{ code: "failed", name: "Kino" }]);
    expect(remoteText(`${good.id}.ics`)).toBeDefined();
  });

  it("does not save an editor over a change that a sync brought", async () => {
    const entry = await syncedEvent();
    const { content, date, time, duration } = entry;
    const opened = { content, date, time, duration };
    fake.put(`${PRIVATE}a.ics`, ics("Zahnarzt", DAY, ["DESCRIPTION:Karte"]));
    await sync();
    const late = await change(entry.id, { content: "Arzt", opened });
    expect(late.status).toBe(409);
    expect((await entries())[0].content).toContain("Karte");
    const [{ content: now }] = await entries();
    const again = { content: "Arzt", opened: { ...opened, content: now } };
    expect((await change(entry.id, again)).status).toBe(200);
  });

  it("accepts a write that comes again because its answer got lost", async () => {
    const entry = await syncedEvent();
    const { content, date, time, duration } = entry;
    const write = {
      content: "Arzt",
      opened: { content, date, time, duration },
    };
    expect((await change(entry.id, write)).status).toBe(200);
    expect((await change(entry.id, write)).status).toBe(200);
  });

  it("asks about an event that the owner deleted and that moved away", async () => {
    const entry = await syncedEvent();
    await call("DELETE", `/api/entries/${entry.id}`);
    fake.calendars.set("arbeit", { canWrite: true });
    await connect();
    fake.events.delete(`${PRIVATE}a.ics`);
    const far = addDaysToKey(TODAY, 400);
    fake.put("/home/arbeit/b.ics", ics("Zahnarzt", far), { isOutside: true });
    const { conflicts } = await sync();
    expect(conflicts).toEqual([
      expect.objectContaining({
        entryId: entry.id,
        orgme: { kind: "deleted" },
      }),
    ]);
  });

  it("goes on when iCloud refuses the search for a moved event", async () => {
    await syncedEvent();
    fake.events.delete(`${PRIVATE}a.ics`);
    fake.put(`${PRIVATE}b.ics`, ics("Friseur"));
    fake.isSearchRefused = true;
    const { problems } = await sync();
    expect(problems).toEqual([{ code: "failed", name: "Zahnarzt" }]);
    expect(await entries()).toHaveLength(2);
  });

  it("leaves the events of another Apple ID on both sides", async () => {
    await syncedEvent();
    fake.calendars.clear();
    fake.calendars.set("anderes", { canWrite: true });
    await connect("anderes");
    expect((await sync()).lastCounts).toEqual({ toOrgMe: 0, toICloud: 0 });
    expect(remoteText()).toBeDefined();
    expect(await entries()).toHaveLength(1);
  });

  it("finds an event that moved to another calendar and out of the range", async () => {
    const entry = await syncedEvent();
    fake.calendars.set("arbeit", { canWrite: true });
    await connect();
    fake.events.delete(`${PRIVATE}a.ics`);
    const far = addDaysToKey(TODAY, 400);
    fake.put("/home/arbeit/b.ics", ics("Zahnarzt", far), { isOutside: true });
    await sync();
    expect(await entries()).toEqual([
      expect.objectContaining({ id: entry.id, date: far }),
    ]);
  });

  it("makes no second event without its state, also after a move", async () => {
    const entry = await syncedEvent();
    fake.calendars.set("arbeit", { canWrite: true });
    await connect();
    const text = remoteText()!;
    fake.events.delete(`${PRIVATE}a.ics`);
    fake.put("/home/arbeit/b.ics", text);
    await sync();
    fs.rmSync(state());
    await connect();
    await sync();
    expect((await entries()).map(({ id }) => id)).toEqual([entry.id]);
    expect(fake.events.size).toBe(1);
  });

  it("keeps two events with the same UID apart", async () => {
    fake.calendars.set("arbeit", { canWrite: true });
    fake.put(`${PRIVATE}a.ics`, ics("Zahnarzt"));
    fake.put("/home/arbeit/b.ics", ics("Zahnarzt"));
    await connect();
    await sync();
    expect(await entries()).toHaveLength(2);
    expect((await sync()).lastCounts).toEqual({ toOrgMe: 0, toICloud: 0 });
  });

  it("purges a note with a damaged state, and keeps an event", async () => {
    const event = await syncedEvent();
    const note = await addEvent("Notiz", { type: "note" });
    fs.writeFileSync(state(), "{ broken");
    await purge(note.id);
    await purge(event.id);
    const notes = await call<Entry[]>("GET", "/api/entries?deleted=1");
    expect(notes.body.map(({ id }) => id)).toEqual([event.id]);
    expect(fs.readFileSync(dayFile(DAY), "utf8")).toContain(event.id);
  });

  it("sends whole days that got a time of day, once", async () => {
    await connect();
    const entry = await addEvent("Urlaub", { time: undefined });
    expect(entry.duration).toBe("1d");
    await sync();
    await change(entry.id, { time: "15:00", duration: "" });
    expect((await sync()).lastCounts.toICloud).toBe(1);
    expect(remoteText(`${entry.id}.ics`)).toMatch(/DTSTART[^\r\n]*T\d{6}/);
    expect((await sync()).lastCounts.toICloud).toBe(0);
  });

  it("makes a restored entry a new event", async () => {
    const entry = await syncedEvent();
    await call("DELETE", `/api/entries/${entry.id}`);
    await sync();
    expect(fake.events.size).toBe(0);
    await call("POST", `/api/entries/${entry.id}/restore`);
    await sync();
    expect(remoteText(`${entry.id}.ics`)).toContain("SUMMARY:Zahnarzt");
  });

  it("leaves the events of a calendar that is not selected any more", async () => {
    await syncedEvent();
    await icloud("PUT", "/calendars", { selected: [], target: null });
    fake.events.delete(`${PRIVATE}a.ics`);
    await sync();
    expect(await entries()).toHaveLength(1);
  });

  it("names a selected calendar that is gone", async () => {
    await syncedEvent();
    fake.calendars.delete("privat");
    const { problems } = await sync();
    expect(problems).toEqual([{ code: "calendar-missing", name: "privat" }]);
    expect(await entries()).toHaveLength(1);
  });

  it("ends a series without any date, and names it", async () => {
    await connect();
    const never = "RRULE:FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30";
    fake.put(`${PRIVATE}s.ics`, ics("Nie", DAY, [never]));
    fake.put(`${PRIVATE}a.ics`, ics("Zahnarzt"));
    const { problems } = await sync();
    expect(problems.map(({ code }) => code)).toEqual(["unreadable"]);
    expect(await entries()).toHaveLength(1);
  });

  it("goes on when iCloud refuses one event, and names it", async () => {
    await syncedEvent();
    fake.put(`${PRIVATE}a.ics`, ics("Zahnarzt"), { isOutside: true });
    fake.put(`${PRIVATE}b.ics`, ics("Friseur"));
    fake.failWith = (method) => (method === "GET" ? 403 : null);
    const { problems } = await sync();
    expect(problems).toEqual([{ code: "failed", name: "Zahnarzt" }]);
    expect(await entries()).toHaveLength(2);
  });

  it("keeps the events of a broken answer out of the log", async () => {
    await connect();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fake.brokenReport = "<d:multistatus><geheimer Termin";
    const { status } = await icloud("POST", "/sync");
    const lines = log.mock.calls.flat().map((part) => inspect(part));
    log.mockRestore();
    expect(status).toBe(502);
    expect(lines.join("\n")).not.toContain("geheimer Termin");
  });

  it("keeps the password of a damaged login file out of the log", async () => {
    await connect();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const file = path.join(folder, fs.readdirSync(folder)[0]);
    fs.writeFileSync(file, `{"password":${FAKE_LOGIN.password}}`);
    const { status } = await icloud("GET");
    const lines = log.mock.calls.flat().map((part) => inspect(part));
    log.mockRestore();
    expect(status).toBe(500);
    expect(lines.join("\n")).not.toContain(FAKE_LOGIN.password.slice(0, 4));
  });

  it("keeps the zone of the first connection", async () => {
    await connect();
    const other = { ...FAKE_LOGIN, zone: "America/New_York" };
    expect((await icloud("PUT", "/login", other)).body.zone).toBe(ZONE);
  });

  it("covers 30 days back and 365 days ahead", async () => {
    await connect();
    const queries: string[] = [];
    fake.onReport = (body) => queries.push(body);
    await sync();
    const compact = (days: number) => stamp(addDaysToKey(TODAY, days - 1));
    expect(queries[0]).toMatch(
      new RegExp(`start="${compact(-30)}T2[23]0000Z"`),
    );
    expect(queries[0]).toMatch(new RegExp(`end="${compact(366)}T2[23]0000Z"`));
  });
});

describe("an event that both sides changed", () => {
  async function conflict(): Promise<{ entry: Entry; choice: object }> {
    const entry = await syncedEvent();
    await change(entry.id, { content: "Von OrgMe" });
    fake.put(`${PRIVATE}a.ics`, ics("Vom Telefon"));
    const { conflicts } = await sync();
    expect(conflicts).toHaveLength(1);
    const { entryId, version } = conflicts[0];
    return { entry, choice: { entryId, version } };
  }

  it("stays on both sides until the owner chooses", async () => {
    await conflict();
    expect((await sync()).conflicts[0]).toMatchObject({
      orgme: { kind: "event", event: { title: "Von OrgMe" } },
      icloud: { title: "Vom Telefon" },
    });
    expect(fake.writes).toEqual([]);
  });

  it("takes the version that the owner chose", async () => {
    const { choice } = await conflict();
    const { conflicts } = await sync([{ ...choice, keep: "orgme" }]);
    expect(conflicts).toEqual([]);
    expect(remoteText()).toContain("SUMMARY:Von OrgMe");
  });

  it("takes the version of iCloud into the entry", async () => {
    const { choice } = await conflict();
    await sync([{ ...choice, keep: "icloud" }]);
    expect((await entries())[0].content).toBe("Vom Telefon");
  });

  it("asks again when a version changed after the page showed it", async () => {
    const { choice } = await conflict();
    fake.put(`${PRIVATE}a.ics`, ics("Noch später"));
    const { conflicts } = await sync([{ ...choice, keep: "orgme" }]);
    expect(conflicts).toHaveLength(1);
    expect(remoteText()).toContain("Noch später");
  });

  it("asks when one side deleted what the other changed", async () => {
    const entry = await syncedEvent();
    await change(entry.id, { content: "Von OrgMe" });
    fake.events.delete(`${PRIVATE}a.ics`);
    const { conflicts } = await sync();
    expect(conflicts[0].icloud).toBeNull();
    const { entryId, version } = conflicts[0];
    await sync([{ entryId, version, keep: "orgme" }]);
    expect(remoteText(`${entry.id}.ics`)).toContain("Von OrgMe");
  });

  it("asks when the entry became a note, and keeps the note", async () => {
    const entry = await syncedEvent();
    await change(entry.id, { type: "note" });
    const { conflicts } = await sync();
    expect(conflicts[0].orgme).toEqual({ kind: "other" });
    const { entryId, version } = conflicts[0];
    await sync([{ entryId, version, keep: "orgme" }]);
    expect(fake.events.size).toBe(0);
    const notes = await call<Entry[]>("GET", "/api/entries?type=note");
    expect(notes.body).toHaveLength(1);
  });
});
