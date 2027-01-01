// id: ADR-2027-01-01-6ey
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

  it("brings the task back with the next deadline when it is finished", async () => {
    const rent = await create({
      date: "2026-12-20",
      deadline: "2027-01-01",
      follow_up: "2026-12-30",
      priority: "high",
      complexity: "low",
      repeat: "1m",
    });
    const finished = await change(rent.id, { status: "finished" });

    expect(finished.status).toBe("finished");
    const open = await openTasks();
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      date: TODAY,
      content: "Pay rent",
      deadline: "2027-02-01",
      follow_up: "2027-01-30",
      priority: "high",
      complexity: "low",
      repeat: "1m",
    });
  });

  it("brings each missed date back in its turn", async () => {
    await create({ deadline: "2026-11-01", repeat: "1m" });
    const deadlines: (string | null)[] = [];
    for (let n = 0; n < 3; n++) {
      const [task] = await openTasks();
      await change(task.id, { status: "finished" });
      deadlines.push((await openTasks())[0].deadline);
    }
    expect(deadlines).toEqual(["2026-12-01", "2027-01-01", "2027-02-01"]);
  });

  it.each(["2026-12-20", TODAY])(
    "keeps people, topics, and an empty checklist, from a task of %s",
    async (date) => {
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
      const task = await create({
        date,
        content: "Call @Anna\n- [x] ask\n- [ ] note",
        assigneeIds: ["anna"],
        mentionIds: ["anna"],
        repeat: "1w",
      });
      await change(task.id, { status: "finished" });
      const [next] = await openTasks();
      expect(next.content).toBe("Call @Anna\n- [ ] ask\n- [ ] note");
      expect(next.entities.map((e) => e.role).sort()).toEqual([
        "assignee",
        "mention",
      ]);
    },
  );

  it.each(["2026-12-20", TODAY])(
    "takes the next task back when the finish of a task of %s was a mistake",
    async (date) => {
      const rent = await create({ date, deadline: "2027-01-01", repeat: "1m" });
      await change(rent.id, { status: "finished" });
      await change(rent.id, { status: "open" });
      expect((await openTasks()).map((t) => t.id)).toEqual([rent.id]);

      // The repetition goes on after the second finish.
      await change(rent.id, { status: "finished" });
      expect((await openTasks()).map((t) => t.deadline)).toEqual([
        "2027-02-01",
      ]);
    },
  );

  it("creates one next task only, also when the finished one opens again later", async () => {
    const rent = await create({ deadline: "2027-01-01", repeat: "1m" });
    await change(rent.id, { status: "finished" });
    await change(rent.id, { status: "finished" });
    const [next] = await openTasks();
    await change(next.id, { status: "ongoing" });
    await change(rent.id, { status: "open" });
    await change(rent.id, { status: "finished" });
    expect(await openTasks()).toEqual([]);
    expect((await fetch(`${baseUrl}/${next.id}`)).status).toBe(200);
  });

  it("goes on when the owner deleted the next task and finishes again", async () => {
    const rent = await create({ deadline: "2027-01-01", repeat: "1m" });
    await change(rent.id, { status: "finished" });
    const [next] = await openTasks();
    await change(next.id, { status: "ongoing" });
    await change(rent.id, { status: "open" });
    await fetch(`${baseUrl}/${next.id}`, { method: "DELETE" });
    await change(rent.id, { status: "finished" });
    expect((await openTasks()).map((t) => t.deadline)).toEqual(["2027-02-01"]);
  });

  it("writes the next task first, so a failed write never ends the repetition", async () => {
    const rent = await create({ deadline: "2027-01-01", repeat: "1m" });
    // The finished task moves to a day whose file cannot be written.
    fs.mkdirSync(path.join(root, "journal", "2026"), { recursive: true });
    fs.mkdirSync(dayFile("2026-12-01"));
    const res = await fetch(`${baseUrl}/${rent.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "finished", date: "2026-12-01" }),
    });
    expect(res.status).toBe(500);
    const text = fs.readFileSync(dayFile(TODAY), "utf-8");
    expect(text).toContain("deadline=2027-01-01");
    expect(text).toContain("deadline=2027-02-01");
  });

  it("finishes and moves a task in one change", async () => {
    const rent = await create({
      date: "2026-12-20",
      deadline: "2027-01-01",
      repeat: "1m",
    });
    await change(rent.id, { status: "finished", date: TODAY });
    const all = (await (
      await fetch(`${baseUrl}?date=${TODAY}`)
    ).json()) as Entry[];
    expect(all.map((t) => t.status).sort()).toEqual(["finished", "open"]);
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
    const task = await create({ deadline: "2027-01-31", repeat: "1m" });
    await change(task.id, { status: "finished" });
    const [february] = await openTasks();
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

  it("creates no next task for a finish by hand", async () => {
    const task = await create({ deadline: TODAY, repeat: "1m" });
    await editByHand("status=open", "status=finished");
    expect(store.getEntry(task.id)?.status).toBe("finished");
    expect(await openTasks()).toEqual([]);
  });

  it("keeps a hand-written rule on a note, which does not repeat", async () => {
    const note = await create({ type: "note" });
    await editByHand("status=open", "repeat=1m status=open");
    const changed = await change(note.id, { priority: "high" });
    expect(changed).toMatchObject({ repeat: null, deadline: null });
    expect(fs.readFileSync(dayFile(TODAY), "utf-8")).toContain("repeat=1m");
  });

  it("refuses a finish with a hand-written deadline that is no date", async () => {
    const task = await create({ deadline: TODAY, repeat: "1m" });
    await editByHand(`deadline=${TODAY}`, "deadline=soon");
    const res = await send("PUT", `/${task.id}`, { status: "finished" });
    expect(res.status).toBe(400);
    expect((await openTasks()).map((t) => t.id)).toEqual([task.id]);
  });

  it("keeps a hand-written value that is no rule", async () => {
    const task = await create({ deadline: TODAY, repeat: "1m" });
    await editByHand("repeat=1m", "repeat=sometimes");
    const finished = await change(task.id, { status: "finished" });
    expect(finished.repeat).toBeNull();
    expect(await openTasks()).toEqual([]);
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
});
