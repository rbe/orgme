// id: ADR-0007
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import type { EntryRow } from "../core/store.ts";

/** The read tools of the assistant on small invented data. */

function entry(over: Partial<EntryRow> & Pick<EntryRow, "id">): EntryRow {
  return {
    date: "2026-03-10",
    time: null,
    type: "task",
    content: "Inhalt",
    status: "open",
    priority: null,
    complexity: null,
    deadline: null,
    follow_up: null,
    repeat: null,
    duration: null,
    last_day: null,
    location: null,
    deleted: 0,
    created_at: "2026-03-01T00:00:00Z",
    updated_at: "2026-03-01T00:00:00Z",
    file_path: "",
    ...over,
  };
}

let root = "";
type Tools = ReturnType<
  typeof import("./assistantTools.ts").createAssistantTools
>;
let tools: Tools;
let store: import("../core/store.ts").Store;

async function run(name: string, args: Record<string, unknown> = {}) {
  const t = tools.find((x) => x.name === name);
  if (!t) throw new Error(`no tool ${name}`);
  return String(
    await (t as { invoke: (a: unknown) => Promise<unknown> }).invoke(args),
  );
}

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-assistant-"));
  vi.resetModules();
  const { initStore } = await import("../core/store.ts");
  store = initStore(root);
  const { createAssistantTools } = await import("./assistantTools.ts");
  tools = createAssistantTools();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("createAssistantTools", () => {
  it("returns the 6 tools in module order", () => {
    const names = tools.map((t) => t.name);
    expect(names).toEqual([
      "search_entries",
      "get_recent_entries",
      "list_entities",
      "get_entry",
      "list_tasks",
      "list_events",
    ]);
  });
});

describe("get_entry", () => {
  it("names the repeat rule of a task", async () => {
    store.upsertEntry(entry({ id: "rent", repeat: "1m" }));
    const found = JSON.parse(await run("get_entry", { id: "rent" }));
    expect(found).toMatchObject({ id: "rent", repeat: "1m" });
  });
});

describe("list_tasks", () => {
  beforeEach(() => {
    store.upsertEntry(
      entry({
        id: "a",
        status: "open",
        deadline: "2026-04-01",
        priority: "high",
      }),
    );
    store.upsertEntry(
      entry({ id: "b", status: "finished", deadline: "2026-04-02" }),
    );
    store.upsertEntry(
      entry({ id: "c", status: "ongoing", deadline: "2026-05-01" }),
    );
    store.upsertEntry(entry({ id: "d", status: "open", deleted: 1 }));
    store.upsertEntry(entry({ id: "e", type: "note" }));
  });

  it("lists unfinished, not deleted tasks with the fields", async () => {
    const rows = JSON.parse(await run("list_tasks"));
    expect(rows.map((r: { id: string }) => r.id).sort()).toEqual(["a", "c"]);
    const a = rows.find((r: { id: string }) => r.id === "a");
    expect(Object.keys(a).sort()).toEqual(
      [
        "content",
        "date",
        "deadline",
        "id",
        "priority",
        "repeat",
        "status",
      ].sort(),
    );
  });

  it("filters by status and deadline range", async () => {
    const fin = JSON.parse(await run("list_tasks", { status: "finished" }));
    expect(fin.map((r: { id: string }) => r.id)).toEqual(["b"]);
    const ranged = JSON.parse(
      await run("list_tasks", {
        deadlineFrom: "2026-04-01",
        deadlineTo: "2026-04-30",
      }),
    );
    expect(ranged.map((r: { id: string }) => r.id)).toEqual(["a"]);
  });

  it("returns at most 50 rows and cuts content at 300 characters", async () => {
    for (let i = 0; i < 60; i++)
      store.upsertEntry(entry({ id: `m${i}`, content: "x".repeat(500) }));
    const rows = JSON.parse(await run("list_tasks"));
    expect(rows).toHaveLength(50);
    expect(rows[0].content.length).toBeLessThanOrEqual(300);
  });

  it("rejects a malformed date", async () => {
    await expect(
      run("list_tasks", { deadlineFrom: "morgen" }),
    ).rejects.toThrow();
  });
});

// id: ADR-2027-01-01-rs6
it("has no tool that starts a sync with iCloud", () => {
  const names = tools.map(({ name }) => name);
  expect(names).toContain("list_events");
  expect(names.filter((name) => /sync|cloud/i.test(name))).toEqual([]);
});

describe("list_events", () => {
  beforeEach(() => {
    store.upsertEntry(
      entry({
        id: "ev1",
        type: "event",
        date: "2026-03-10",
        content: "Zahnarzt",
      }),
    );
    store.upsertEntry(
      entry({ id: "ev2", type: "event", date: "2026-03-31", content: "Spaet" }),
    );
    store.upsertEntry(
      entry({ id: "ev3", type: "event", date: "2026-04-02", content: "April" }),
    );
    store.upsertEntry(
      entry({
        id: "tk",
        type: "task",
        date: "2026-02-01",
        deadline: "2026-03-20",
      }),
    );
  });

  it("returns events and deadlines of the range, oldest first", async () => {
    const rows = JSON.parse(
      await run("list_events", { from: "2026-03-01", to: "2026-03-31" }),
    );
    expect(rows.map((r: { id: string }) => r.id)).toEqual(["ev1", "tk", "ev2"]);
    expect(Object.keys(rows[0]).sort()).toEqual([
      "content",
      "date",
      "id",
      "type",
    ]);
  });

  // id: ADR-2027-01-01-rs6
  it("gives an event of more days on the first day of the range", async () => {
    store.upsertEntry(
      entry({
        id: "trip",
        type: "event",
        date: "2026-04-28",
        duration: "5d",
        last_day: "2026-05-02",
      }),
    );
    const rows = JSON.parse(
      await run("list_events", { from: "2026-05-01", to: "2026-05-31" }),
    );
    expect(rows).toEqual([
      expect.objectContaining({ id: "trip", date: "2026-05-01" }),
    ]);
  });

  // id: ADR-2027-01-01-rs6
  it("names a date that only iCloud has, without an id", async () => {
    const { writeShownDates } = await import("../calendar/icloud/syncState.ts");
    const date = "2026-05-04";
    writeShownDates(root, [
      {
        title: "Chorprobe",
        date,
        time: "18:00",
        length: "90m",
        lastDay: date,
        location: "Gemeindehaus",
        calendar: "Privat",
        reason: "series",
      },
    ]);
    const rows = JSON.parse(
      await run("list_events", { from: "2026-05-01", to: "2026-05-31" }),
    );
    expect(rows).toEqual([
      {
        date,
        type: "event",
        content: "18:00 · Chorprobe · Gemeindehaus",
        onlyInICloud: true,
      },
    ]);
  });

  it("spans months", async () => {
    const rows = JSON.parse(
      await run("list_events", { from: "2026-03-25", to: "2026-04-05" }),
    );
    expect(rows.map((r: { id: string }) => r.id)).toEqual(["ev2", "ev3"]);
  });

  it("refuses a range of more than 92 days and a reversed range", async () => {
    const long = JSON.parse(
      await run("list_events", { from: "2026-01-01", to: "2026-12-31" }),
    );
    expect(long.error).toMatch(/92/);
    const rev = JSON.parse(
      await run("list_events", { from: "2026-03-10", to: "2026-03-01" }),
    );
    expect(rev.error).toBeDefined();
    const ok = JSON.parse(
      await run("list_events", { from: "2026-01-01", to: "2026-04-02" }),
    );
    expect(Array.isArray(ok)).toBe(true);
  });
});
