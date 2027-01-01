// id: ADR-2027-01-01-6ey ADR-2027-01-01-z9a
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";
import type { Entry } from "../../../shared/src/kernel/types.ts";

const classified = vi.hoisted(() => ({ answer: null as object | null }));
vi.mock("../ai/captureClassify.ts", () => ({
  classifyCaptureIfEnabled: async () => classified.answer,
}));

const TODAY = "2027-01-05";

describe("repeating tasks", () => {
  let root: string;
  let server: Server;
  let baseUrl: string;
  let store: import("../core/store.ts").Store;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T10:00:00`) });
    classified.answer = null;
    root = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-repeat-"));
    vi.resetModules();
    const { initStore } = await import("../core/store.ts");
    store = initStore(root);
    const { entriesRouter } = await import("./routes.ts");
    const app = express();
    app.use(express.json());
    app.use("/api/entries", entriesRouter);
    server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/entries`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    store.flushPendingSave();
    fs.rmSync(root, { recursive: true, force: true });
    vi.useRealTimers();
  });

  async function send(method: string, url: string, body: object) {
    const res = await fetch(baseUrl + url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Entry };
  }

  const create = async (body: object) =>
    (await send("POST", "", { type: "task", content: "Pay rent", ...body }))
      .body;
  const change = async (id: string, body: object) =>
    (await send("PUT", `/${id}`, body)).body;
  const openTasks = async () =>
    (await (await fetch(`${baseUrl}?type=task&status=open`)).json()) as Entry[];
  const dayFile = (day: string) =>
    path.join(root, "journal", day.slice(0, 4), `${day}.md`);

  /** The day changes while the server runs, or the server starts on `day`. */
  async function onDay(day: string) {
    vi.setSystemTime(new Date(`${day}T00:01:00`));
    const { addDueTasks } = await import("./repeatingTask.ts");
    addDueTasks(day);
  }

  const allTasks = async () => {
    const res = await fetch(`${baseUrl}?type=task`);
    return ((await res.json()) as Entry[]).sort((a, b) =>
      (a.deadline ?? "").localeCompare(b.deadline ?? ""),
    );
  };
  const deadlines = async () => (await allTasks()).map((t) => t.deadline);

  it("adds the next task on its date, while the last one is still open", async () => {
    const rent = await create({
      deadline: "2027-02-01",
      follow_up: "2027-01-30",
      priority: "high",
      complexity: "low",
      repeat: "1m",
    });
    await onDay("2027-02-28");
    expect(await deadlines()).toEqual(["2027-02-01"]);

    await onDay("2027-03-01");
    const [february, march] = await allTasks();
    expect(february).toMatchObject({
      id: rent.id,
      status: "open",
      repeat: null,
    });
    expect(march).toMatchObject({
      date: "2027-03-01",
      status: "open",
      content: "Pay rent",
      deadline: "2027-03-01",
      follow_up: "2027-02-27",
      priority: "high",
      complexity: "low",
      repeat: "1m",
    });
  });

  it("adds nothing at a finish, and the next task on its date", async () => {
    const rent = await create({ deadline: TODAY, repeat: "1m" });
    const finished = await change(rent.id, { status: "finished" });
    expect(finished).toMatchObject({ status: "finished", repeat: "1m" });
    expect(await openTasks()).toEqual([]);
    await onDay("2027-02-05");
    expect((await openTasks()).map((t) => t.deadline)).toEqual(["2027-02-05"]);
  });

  it("adds each date that passed while OrgMe was off, once", async () => {
    await create({ deadline: TODAY, repeat: "1m" });
    await onDay("2027-04-20");
    await onDay("2027-04-20");
    await onDay("2027-04-21");
    expect(await deadlines()).toEqual([
      TODAY,
      "2027-02-05",
      "2027-03-05",
      "2027-04-05",
    ]);
  });

  it("adds the past dates of a new task at once", async () => {
    const created = await create({ deadline: "2026-11-01", repeat: "1m" });
    expect(created.repeat).toBe("1m");
    expect(await deadlines()).toEqual([
      "2026-11-01",
      "2026-12-01",
      "2027-01-01",
    ]);
  });

  it("adds the newest 31 dates at most", async () => {
    await create({ deadline: "2017-01-05", repeat: "1d" });
    const all = await deadlines();
    expect(all).toHaveLength(32);
    expect(all.at(1)).toBe("2026-12-06");
    expect(all.at(-1)).toBe(TODAY);
  });

  it("keeps people and topics, and empties the checklist", async () => {
    const anna = path.join(root, "entities", "anna.md");
    const { writeEntityFile } = await import("./markdown.ts");
    const { indexEntityFile } = await import("./indexer.ts");
    writeEntityFile(anna, {
      id: "anna",
      type: "person",
      name: "Anna",
      created: TODAY,
    });
    indexEntityFile(anna);
    await create({
      content: "Call @Anna\n- [x] ask\n- [ ] note",
      assigneeIds: ["anna"],
      mentionIds: ["anna"],
      repeat: "1w",
    });
    await onDay("2027-01-12");
    const next = (await allTasks())[1];
    expect(next.content).toBe("Call @Anna\n- [ ] ask\n- [ ] note");
    expect(next.entities.map((e) => e.role).sort()).toEqual([
      "assignee",
      "mention",
    ]);
  });

  it("stands in one day file with the older task", async () => {
    await create({ date: "2027-01-12", deadline: TODAY, repeat: "1w" });
    await onDay("2027-01-12");
    expect(await deadlines()).toEqual([TODAY, "2027-01-12"]);
  });

  it("writes no second task after a stop between the two writes", async () => {
    await create({ deadline: TODAY, repeat: "1w" });
    const before = fs.readFileSync(dayFile(TODAY), "utf-8");
    await onDay("2027-01-12");
    // The next task is on disk, and the older one still holds the rule.
    fs.writeFileSync(dayFile(TODAY), before);
    const { indexJournalFile } = await import("./indexer.ts");
    indexJournalFile(dayFile(TODAY));
    await onDay("2027-01-13");
    expect((await allTasks()).map((t) => [t.deadline, t.repeat])).toEqual([
      [TODAY, null],
      ["2027-01-12", "1w"],
    ]);
  });

  it("tries again after a day file could not be written, and adds the others", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await create({ content: "trash", deadline: TODAY, repeat: "1w" });
    await create({ content: "plants", deadline: TODAY, repeat: "8d" });
    fs.mkdirSync(dayFile("2027-01-12"), { recursive: true });
    await onDay("2027-01-13");
    expect(await deadlines()).toEqual([TODAY, TODAY, "2027-01-13"]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0])).not.toContain("trash");

    fs.rmdirSync(dayFile("2027-01-12"));
    await onDay("2027-01-14");
    expect(await deadlines()).toContain("2027-01-12");
  });

  it("ends when the owner deletes the task that holds the rule", async () => {
    const rent = await create({ deadline: TODAY, repeat: "1m" });
    await fetch(`${baseUrl}/${rent.id}`, { method: "DELETE" });
    await onDay("2027-03-01");
    expect(await deadlines()).toEqual([]);
  });

  it("starts again from an older task after the next one was deleted", async () => {
    const rent = await create({ deadline: TODAY, repeat: "1m" });
    await onDay("2027-02-05");
    const february = (await allTasks())[1];
    await fetch(`${baseUrl}/${february.id}`, { method: "DELETE" });
    await change(rent.id, { repeat: "1m" });
    expect(await deadlines()).toEqual([TODAY, "2027-02-05"]);
  });

  it("gives an older task a repetition of its own", async () => {
    const rent = await create({ deadline: TODAY, repeat: "1m" });
    await onDay("2027-02-05");
    await change(rent.id, { repeat: "2w" });
    expect((await allTasks()).map((t) => [t.deadline, t.repeat])).toEqual([
      [TODAY, null],
      ["2027-01-19", null],
      ["2027-02-02", "2w"],
      ["2027-02-05", "1m"],
    ]);
  });

  it("writes a new task when the earlier one became a note", async () => {
    const rent = await create({ deadline: TODAY, repeat: "1m" });
    await onDay("2027-02-05");
    await change((await allTasks())[1].id, { type: "note" });
    await change(rent.id, { repeat: "1m" });
    await onDay("2027-03-05");
    expect(await deadlines()).toEqual([TODAY, "2027-02-05", "2027-03-05"]);
  });

  it("adds the missed dates when the owner restores the task", async () => {
    const rent = await create({ deadline: TODAY, repeat: "1m" });
    await fetch(`${baseUrl}/${rent.id}`, { method: "DELETE" });
    await onDay("2027-02-05");
    await fetch(`${baseUrl}/${rent.id}/restore`, { method: "POST" });
    expect(await deadlines()).toEqual([TODAY, "2027-02-05"]);
  });

  it("does not stop the server when the index cannot be saved", async () => {
    await create({ deadline: TODAY, repeat: "1m" });
    vi.spyOn(store, "save").mockImplementation(() => {
      throw new Error("no space left");
    });
    await onDay("2027-02-05");
    vi.restoreAllMocks();
    expect(await deadlines()).toEqual([TODAY, "2027-02-05"]);
  });

  it("looks when the server starts", async () => {
    await create({ deadline: TODAY, repeat: "1m" });
    store.flushPendingSave();
    vi.setSystemTime(new Date("2027-02-05T08:00:00"));
    vi.resetModules();
    vi.stubEnv("ORGME_DATADIR", root);
    vi.doMock("./watcher.ts", () => ({ startWatcher: () => {} }));
    const { bootstrapApp } = await import("../core/bootstrapApp.ts");
    bootstrapApp();
    const { getStore } = await import("../core/store.ts");
    const started = getStore().queryEntries({ type: "task" });
    expect(started.map((t) => t.deadline)).toEqual(["2027-02-05", TODAY]);
    getStore().flushPendingSave();
    vi.doUnmock("./watcher.ts");
    vi.unstubAllEnvs();
  });

  it("looks at the start and at each new day", async () => {
    await create({ deadline: TODAY, repeat: "1d" });
    vi.useFakeTimers({
      toFake: ["Date", "setInterval", "clearInterval"],
      now: new Date("2027-01-06T23:58:30"),
    });
    const { startRepeatingTasks } = await import("./repeatingTask.ts");
    const timer = startRepeatingTasks();
    expect(store.queryEntries({ type: "task" })).toHaveLength(2);
    vi.advanceTimersByTime(60_000);
    expect(store.queryEntries({ type: "task" })).toHaveLength(2);
    vi.advanceTimersByTime(60_000);
    expect(store.queryEntries({ type: "task" })).toHaveLength(3);
    clearInterval(timer);
  });

  it("gives a rule without a deadline the day of today", async () => {
    expect(await create({ repeat: "1w" })).toMatchObject({ deadline: TODAY });
    const plain = await create({});
    expect(await change(plain.id, { repeat: "1d" })).toMatchObject({
      repeat: "1d",
      deadline: TODAY,
    });
  });

  it("ends the repetition without a rule, without a deadline, and as a note", async () => {
    for (const end of [{ repeat: "" }, { deadline: "" }, { type: "note" }]) {
      const task = await create({ deadline: TODAY, repeat: "1m" });
      expect(await change(task.id, end)).toMatchObject({ repeat: null });
    }
  });

  it("keeps the wanted day when the same deadline is saved again", async () => {
    await create({ deadline: "2027-01-31", repeat: "1m" });
    await onDay("2027-02-28");
    const february = (await allTasks())[1];
    expect(february).toMatchObject({ deadline: "2027-02-28", repeat: "1m@31" });
    const same = { deadline: "2027-02-28", repeat: "1m" };
    expect(await change(february.id, same)).toMatchObject({ repeat: "1m@31" });
    const other = { deadline: "2027-02-27" };
    expect(await change(february.id, other)).toMatchObject({ repeat: "1m" });
  });

  it("stays a task after a text edit without a marker", async () => {
    const task = await create({ repeat: "1m" });
    expect(await change(task.id, { content: "Pay the rent" })).toMatchObject({
      type: "task",
      repeat: "1m",
    });
    expect(await change(task.id, { content: "event: move" })).toMatchObject({
      type: "event",
      repeat: null,
    });
  });

  it("refuses a wrong rule and a rule on another type", async () => {
    for (const repeat of ["1m deleted=1", "often", "1m@31", "0d", 5])
      expect(
        (await send("POST", "", { content: "x", type: "task", repeat })).status,
      ).toBe(400);
    const note = await create({ type: "note" });
    const onNote = { content: "x", type: "event", repeat: "1m" };
    expect((await send("POST", "", onNote)).status).toBe(400);
    expect((await send("PUT", `/${note.id}`, { repeat: "1m" })).status).toBe(
      400,
    );
  });

  /** Changes the day file of today by hand, as the owner in an editor. */
  async function editByHand(from: string, to: string) {
    const file = dayFile(TODAY);
    const text = fs.readFileSync(file, "utf-8");
    fs.writeFileSync(file, text.replace(from, to));
    const { indexJournalFile } = await import("./indexer.ts");
    indexJournalFile(file);
  }

  it("keeps a hand-written rule on a note, which does not repeat", async () => {
    const note = await create({ type: "note" });
    await editByHand("status=open", "repeat=1m status=open");
    const changed = await change(note.id, { priority: "high" });
    expect(changed).toMatchObject({ repeat: null, deadline: null });
    expect(fs.readFileSync(dayFile(TODAY), "utf-8")).toContain("repeat=1m");
  });

  it("adds nothing for a hand-written deadline that is no date", async () => {
    await create({ deadline: TODAY, repeat: "1m" });
    await editByHand(`deadline=${TODAY}`, "deadline=soon");
    await onDay("2027-03-01");
    expect(await deadlines()).toEqual(["soon"]);
  });

  it("copies a hand-written follow-up that is no date", async () => {
    await create({ deadline: TODAY, follow_up: TODAY, repeat: "1w" });
    await editByHand(`follow_up=${TODAY}`, "follow_up=soon");
    await onDay("2027-01-12");
    expect((await allTasks())[1].follow_up).toBe("soon");
  });

  it("keeps a hand-written value that is no rule", async () => {
    const task = await create({ deadline: TODAY, repeat: "1m" });
    await editByHand("repeat=1m", "repeat=sometimes");
    const changed = await change(task.id, { priority: "high" });
    expect(changed.repeat).toBeNull();
    await onDay("2027-03-01");
    expect(await deadlines()).toEqual([TODAY]);
    expect(fs.readFileSync(dayFile(TODAY), "utf-8")).toContain(
      "repeat=sometimes",
    );
  });

  describe("from the capture bar", () => {
    const captured = {
      content: "pay rent every month",
      type: undefined,
      classify: true,
      repeat: "1m",
    };

    it("is a task when no AI decides the type", async () => {
      expect(await create(captured)).toMatchObject({
        type: "task",
        repeat: "1m",
        deadline: TODAY,
      });
    });

    it("leaves the type to the AI, and a note gets no rule", async () => {
      const { getStore } = await import("../core/store.ts");
      getStore().setSetting("aiCaptureClassify", "true");
      classified.answer = { type: "note" };
      expect(await create(captured)).toMatchObject({
        type: "note",
        repeat: null,
        deadline: null,
      });
      classified.answer = { type: "task", repeat: "1w" };
      expect(await create({ ...captured, repeat: undefined })).toMatchObject({
        type: "task",
        repeat: "1w",
      });
    });
  });

  it("lists with dueUntil what is not finished and due until that day", async () => {
    await create({ content: "old", deadline: "2027-01-03" });
    await create({ content: "edge", deadline: "2027-01-04" });
    await create({ content: "today", deadline: TODAY });
    await create({ content: "no deadline" });
    const done = await create({ content: "done", deadline: "2027-01-02" });
    await change(done.id, { status: "finished" });
    const res = await fetch(`${baseUrl}?type=task&dueUntil=2027-01-04`);
    const due = (await res.json()) as Entry[];
    expect(due.map((t) => t.content).sort()).toEqual(["edge", "old"]);
    expect((await fetch(`${baseUrl}?dueUntil=soon`)).status).toBe(400);
  });

  it("lists with followUpUntil what is not finished and has a follow-up until that day", async () => {
    await create({ content: "old", type: "note", follow_up: "2027-01-03" });
    await create({ content: "edge", type: "task", follow_up: "2027-01-04" });
    await create({ content: "later", follow_up: "2027-01-05" });
    await create({ content: "only a deadline", deadline: "2027-01-02" });
    const done = await create({
      content: "done",
      type: "task",
      follow_up: "2027-01-02",
    });
    await change(done.id, { status: "finished" });
    const res = await fetch(`${baseUrl}?followUpUntil=2027-01-04`);
    const due = (await res.json()) as Entry[];
    expect(due.map((t) => t.content).sort()).toEqual(["edge", "old"]);
    expect((await fetch(`${baseUrl}?followUpUntil=soon`)).status).toBe(400);
  });
});
