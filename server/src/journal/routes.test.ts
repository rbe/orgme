// id: ADR-0001 ADR-0004
// id: ADR-0006
// id: ADR-0011
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";

async function errorBody(res: Response): Promise<{ error?: string }> {
  return (await res.json()) as { error?: string };
}

/**
 * Mounts a fresh `entriesRouter` against a temp OrgMe data dir. The journal
 * store (`core/store.ts`) is pure-JS/in-memory (no native deps), so
 * `initStore(tmpDir)` is enough to make `getSettings().dataDir` resolve to
 * the temp root that `journalPath()` writes under.
 */
async function startJournalServer(root: string) {
  vi.resetModules();
  const { initStore } = await import("../core/store.ts");
  const store = initStore(root);
  const { entriesRouter } = await import("./routes.ts");

  const app = express();
  app.use(express.json());
  app.use("/api/entries", entriesRouter);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  // The store writes its index 500 ms after a change. stop() writes it at
  // once, so no timer writes into a temp dir that the test has removed.
  const stop = () => {
    server.close();
    store.flushPendingSave();
  };
  return { server, baseUrl: `http://127.0.0.1:${port}`, stop };
}

describe("journal date validation (unit)", () => {
  it("accepts YYYY-MM-DD and rejects everything else", async () => {
    vi.resetModules();
    const { isValidJournalDate } = await import("./dayFile.ts");
    expect(isValidJournalDate("2026-07-14")).toBe(true);
    expect(isValidJournalDate("2026-7-14")).toBe(false);
    expect(isValidJournalDate("2026-07-14T00:00:00Z")).toBe(false);
    expect(isValidJournalDate("../../../etc/passwd")).toBe(false);
    expect(isValidJournalDate("2026-07-14/../../evil")).toBe(false);
    expect(isValidJournalDate("")).toBe(false);
    expect(isValidJournalDate(undefined)).toBe(false);
  });
});

describe("entries routes (integration)", () => {
  let tmpDir: string;
  let stop: () => void;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-journal-test-"));
    fs.mkdirSync(path.join(tmpDir, "journal"), { recursive: true });
    ({ stop, baseUrl } = await startJournalServer(tmpDir));
  });

  afterEach(() => {
    stop();
  });

  it("creates an entry under journal/<year>/<date>.md for a valid date", async () => {
    const res = await fetch(`${baseUrl}/api/entries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "hello world", date: "2026-07-14" }),
    });
    expect(res.status).toBe(201);
    expect(
      fs.existsSync(path.join(tmpDir, "journal", "2026", "2026-07-14.md")),
    ).toBe(true);
  });

  it("rejects a malformed date on POST with 400 and writes no file", async () => {
    const res = await fetch(`${baseUrl}/api/entries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: "hello",
        date: "2026-07-14/../../evil",
      }),
    });
    expect(res.status).toBe(400);
    expect((await errorBody(res)).error).toBeTruthy();

    // Nothing should exist outside (or even inside) the journal dir from this call.
    const journalDir = path.join(tmpDir, "journal");
    const walk = (dir: string): string[] =>
      fs
        .readdirSync(dir, { withFileTypes: true })
        .flatMap((e) =>
          e.isDirectory()
            ? walk(path.join(dir, e.name))
            : [path.join(dir, e.name)],
        );
    expect(walk(journalDir)).toEqual([]);
    expect(fs.existsSync(path.join(tmpDir, "evil.md"))).toBe(false);
  });

  it("rejects a traversal-style date on POST even without matching slashes", async () => {
    const res = await fetch(`${baseUrl}/api/entries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "hello", date: "0000-00-00x" }),
    });
    expect(res.status).toBe(400);
  });

  it("rejects a malformed date on PUT (move to another day) with 400", async () => {
    const create = await fetch(`${baseUrl}/api/entries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "hello", date: "2026-07-14" }),
    });
    const created = (await create.json()) as { id: string };

    const res = await fetch(`${baseUrl}/api/entries/${created.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: "../../evil" }),
    });
    expect(res.status).toBe(400);
    expect(fs.existsSync(path.join(tmpDir, "evil.md"))).toBe(false);
  });
});

/**
 * Ghost-row regression: the index row (`core/store.ts`) survives after its
 * markdown block is gone from disk — edited or deleted outside the app.
 * `PUT`/`DELETE`/`restore` used to answer 200/`{ok:true}` without actually
 * changing anything (the write silently no-oped against an empty parsed
 * journal). They now answer 404 so the client isn't lied to; `purge`
 * deliberately stays lenient so the recycle bin can still clear a ghost.
 */
describe("ghost row: index row survives, markdown file gone (integration)", () => {
  let tmpDir: string;
  let stop: () => void;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-journal-ghost-"));
    fs.mkdirSync(path.join(tmpDir, "journal"), { recursive: true });
    ({ stop, baseUrl } = await startJournalServer(tmpDir));
  });

  afterEach(() => {
    stop();
  });

  /** Creates an entry, then deletes its markdown file straight off disk. */
  async function createOrphan(): Promise<{ id: string; filePath: string }> {
    const create = await fetch(`${baseUrl}/api/entries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "will be orphaned", date: "2026-07-14" }),
    });
    expect(create.status).toBe(201);
    const created = (await create.json()) as { id: string };

    const filePath = path.join(tmpDir, "journal", "2026", "2026-07-14.md");
    expect(fs.existsSync(filePath)).toBe(true);
    fs.rmSync(filePath); // simulate the file vanishing outside the app

    return { id: created.id, filePath };
  }

  it("PUT on a ghost row answers 404 instead of a silent no-op 200 (old: idx===-1 was never checked, so the write no-oped and still reported success)", async () => {
    const { id } = await createOrphan();

    const res = await fetch(`${baseUrl}/api/entries/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "finished" }),
    });
    expect(res.status).toBe(404);
    expect((await errorBody(res)).error).toBe(
      "Eintrag nicht in der Journaldatei gefunden",
    );
  });

  it("DELETE on a ghost row answers 404 instead of a silent no-op 200/{ok:true} (old behaviour)", async () => {
    const { id } = await createOrphan();

    const res = await fetch(`${baseUrl}/api/entries/${id}`, {
      method: "DELETE",
    });
    expect(res.status).toBe(404);
    expect((await errorBody(res)).error).toBe(
      "Eintrag nicht in der Journaldatei gefunden",
    );
  });

  it("restore on a ghost row answers 404 instead of a silent no-op 200/{ok:true} (old behaviour)", async () => {
    const { id } = await createOrphan();

    const res = await fetch(`${baseUrl}/api/entries/${id}/restore`, {
      method: "POST",
    });
    expect(res.status).toBe(404);
    expect((await errorBody(res)).error).toBe(
      "Eintrag nicht in der Journaldatei gefunden",
    );
  });

  it("purge on a ghost row still succeeds — the recycle bin must still be able to clear it (unchanged, deliberately lenient)", async () => {
    const { id } = await createOrphan();

    const purge = await fetch(`${baseUrl}/api/entries/${id}/purge`, {
      method: "POST",
    });
    expect(purge.status).toBe(200);
    expect(await purge.json()).toEqual({ ok: true });

    // The row is now actually gone from the index, not just the file.
    const getAfter = await fetch(`${baseUrl}/api/entries/${id}`);
    expect(getAfter.status).toBe(404);
  });
});

// ── Markdown round-trips through the entry routes (ORGME-MARKDOWN-ROUNDTRIP) ──

describe("entry writes keep what the markdown parser does not model", () => {
  let tmpDir: string;
  let stop: () => void;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-journal-rt-"));
    fs.mkdirSync(path.join(tmpDir, "journal", "2026"), { recursive: true });
    ({ stop, baseUrl } = await startJournalServer(tmpDir));
  });

  afterEach(() => {
    stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const send = (method: string, url: string, body: unknown) =>
    fetch(`${baseUrl}${url}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  it("adding an entry to a hand-written day keeps its text and frontmatter", async () => {
    const file = path.join(tmpDir, "journal", "2026", "2026-09-20.md");
    fs.writeFileSync(
      file,
      '---\ndate: "2026-09-20"\nmood: gut\n---\n\nHeute war ein guter Tag.\n',
    );

    const res = await send("POST", "/api/entries", {
      content: "Neuer Eintrag",
      date: "2026-09-20",
      time: "12:00",
    });

    expect(res.status).toBe(201);
    const text = fs.readFileSync(file, "utf8");
    expect(text).toContain("mood: gut");
    expect(text).toContain("Heute war ein guter Tag.");
    expect(text).toContain("Neuer Eintrag");
  });

  it("keeps a pasted journal block in the text of one entry", async () => {
    const content =
      "Kopie:\n## 10:30 {id=e9 type=task status=open}\n\nalt\n---";
    const created = await send("POST", "/api/entries", {
      content: "Kopie",
      date: "2026-09-20",
    });
    const { id } = (await created.json()) as { id: string };

    const changed = await send("PUT", `/api/entries/${id}`, { content });
    expect(((await changed.json()) as { content: string }).content).toBe(
      content,
    );
    const list = (await (await fetch(`${baseUrl}/api/entries`)).json()) as {
      id: string;
    }[];
    expect(list.map((e) => e.id)).toEqual([id]);
  });

  it("refuses a content that is no text and leaves the entry alone", async () => {
    const created = await send("POST", "/api/entries", { content: "Text" });
    const { id } = (await created.json()) as { id: string };
    for (const answer of [
      await send("POST", "/api/entries", { content: 5 }),
      await send("PUT", `/api/entries/${id}`, { content: null }),
    ]) {
      expect(answer.status).toBe(400);
      expect((await errorBody(answer)).error).toBe("Inhalt muss ein Text sein");
    }
    const entry = await fetch(`${baseUrl}/api/entries/${id}`);
    expect(((await entry.json()) as { content: string }).content).toBe("Text");
  });

  it("moving an entry to another day keeps its assignee and mention links (old: both dropped)", async () => {
    const { getStore } = await import("../core/store.ts");
    const now = new Date().toISOString();
    getStore().upsertEntity({
      id: "bob-1",
      type: "person",
      name: "Bob",
      created_at: now,
      updated_at: now,
      deleted: 0,
      file_path: path.join(tmpDir, "entities", "bob-1.md"),
    });
    const created = (await (
      await send("POST", "/api/entries", {
        content: "Mit @Bob sprechen",
        date: "2026-09-20",
        time: "12:00",
        assigneeIds: ["bob-1"],
        mentionIds: ["bob-1"],
      })
    ).json()) as { id: string; entities: { id: string; role: string }[] };
    expect(created.entities.length).toBeGreaterThan(0);

    const moved = await send("PUT", `/api/entries/${created.id}`, {
      date: "2026-09-21",
    });

    expect(moved.status).toBe(200);
    const body = (await moved.json()) as {
      date: string;
      entities: { id: string; role: string }[];
    };
    expect(body.date).toBe("2026-09-21");
    expect(body.entities.map((e) => `${e.id}:${e.role}`).sort()).toEqual([
      "bob-1:assignee",
      "bob-1:mention",
    ]);
    const { readJournalFile } = await import("./markdown.ts");
    expect(
      readJournalFile(path.join(tmpDir, "journal", "2026", "2026-09-21.md"))
        .refs,
    ).toEqual({ "@Bob": "bob-1" });
  });
});

// ── Heading attribute injection (ORGME-JOURNAL-ATTR-INJECTION) ──

/**
 * `deadline` and `follow_up` went into the entry heading unvalidated and
 * unquoted, so `2026-10-01 deleted=1` added a `deleted=1` attribute and the
 * entry was soft-deleted on the next read. Both are date keys now: anything
 * else is a 400, and nothing is written.
 */
describe("ORGME-JOURNAL-ATTR-INJECTION: deadline and follow_up are date keys", () => {
  let tmpDir: string;
  let stop: () => void;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-journal-attr-"));
    fs.mkdirSync(path.join(tmpDir, "journal"), { recursive: true });
    ({ stop, baseUrl } = await startJournalServer(tmpDir));
  });

  afterEach(() => {
    stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const send = (method: string, url: string, body: unknown) =>
    fetch(`${baseUrl}${url}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  const dayFile = () => path.join(tmpDir, "journal", "2026", "2026-09-20.md");

  for (const field of ["deadline", "follow_up"] as const) {
    it(`POST rejects a ${field} that is not a date key with a German 400 and writes nothing (old: 201, and the entry read back as deleted)`, async () => {
      const res = await send("POST", "/api/entries", {
        content: "Angriff",
        date: "2026-09-20",
        time: "12:00",
        [field]: "2026-10-01 deleted=1",
      });
      expect(res.status).toBe(400);
      expect((await errorBody(res)).error).toMatch(/YYYY-MM-DD/);
      expect(fs.existsSync(dayFile())).toBe(false);
    });

    it(`PUT rejects a ${field} that is not a date key and leaves the entry alone (old: 200, and the entry vanished from the list)`, async () => {
      const created = (await (
        await send("POST", "/api/entries", {
          content: "Bleibt",
          date: "2026-09-20",
          time: "12:00",
        })
      ).json()) as { id: string };

      const res = await send("PUT", `/api/entries/${created.id}`, {
        [field]: "2026-10-01 deleted=1",
      });
      expect(res.status).toBe(400);
      expect((await errorBody(res)).error).toMatch(/YYYY-MM-DD/);

      const list = (await (
        await fetch(`${baseUrl}/api/entries?date=2026-09-20`)
      ).json()) as { id: string }[];
      expect(list.map((e) => e.id)).toEqual([created.id]);
    });

    it(`accepts a real ${field} date and still clears it with ""`, async () => {
      const created = (await (
        await send("POST", "/api/entries", {
          content: "Mit Datum",
          date: "2026-09-20",
          time: "12:00",
          [field]: "2026-10-01",
        })
      ).json()) as Record<string, unknown> & { id: string };
      expect(created[field]).toBe("2026-10-01");

      const cleared = await send("PUT", `/api/entries/${created.id}`, {
        [field]: "",
      });
      expect(cleared.status).toBe(200);
      expect(((await cleared.json()) as Record<string, unknown>)[field]).toBe(
        null,
      );
    });
  }

  it("rejects a date-shaped value that is not a real day (ORGME-JOURNAL-ATTR-INJECTION)", async () => {
    const res = await send("POST", "/api/entries", {
      content: "Kein Tag",
      date: "2026-09-20",
      deadline: "2026-02-30",
    });
    expect(res.status).toBe(400);
  });
});

describe("ORGME-JOURNAL-ATTR-OTHER-FIELDS: the other heading fields are checked", () => {
  let tmpDir: string;
  let stop: () => void;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-journal-attr2-"));
    fs.mkdirSync(path.join(tmpDir, "journal"), { recursive: true });
    ({ stop, baseUrl } = await startJournalServer(tmpDir));
  });

  afterEach(() => {
    stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const send = (method: string, url: string, body: unknown) =>
    fetch(`${baseUrl}${url}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const dayFile = () => path.join(tmpDir, "journal", "2026", "2026-09-20.md");
  const listIds = async () =>
    (
      (await (
        await fetch(`${baseUrl}/api/entries?date=2026-09-20`)
      ).json()) as { id: string }[]
    ).map((e) => e.id);

  // Each value would add `deleted=1` to the heading, so the entry read back
  // as deleted. `time` sits before the braces and could open its own.
  const POST_ATTACKS: [string, string][] = [
    ["type", "note deleted=1"],
    ["priority", "high deleted=1"],
    ["complexity", "low deleted=1"],
    ["time", "12:00 {id=x deleted=1}"],
  ];
  for (const [field, value] of POST_ATTACKS) {
    it(`POST rejects ${field} "${value}" with a German 400 and writes nothing (old: 201)`, async () => {
      const res = await send("POST", "/api/entries", {
        content: "Angriff",
        date: "2026-09-20",
        ...(field === "time" ? {} : { time: "12:00" }),
        [field]: value,
      });
      expect(res.status).toBe(400);
      expect((await errorBody(res)).error).toMatch(/muss/);
      expect(fs.existsSync(dayFile())).toBe(false);
    });
  }

  const PUT_ATTACKS: [string, string][] = [
    ["status", "open deleted=1"],
    ["type", "task deleted=1"],
    ["priority", "high deleted=1"],
    ["complexity", "low deleted=1"],
  ];
  for (const [field, value] of PUT_ATTACKS) {
    it(`PUT rejects ${field} "${value}" and leaves the entry listed (old: 200, entry vanished)`, async () => {
      const created = (await (
        await send("POST", "/api/entries", {
          content: "Bleibt",
          date: "2026-09-20",
          time: "12:00",
        })
      ).json()) as { id: string };

      const res = await send("PUT", `/api/entries/${created.id}`, {
        [field]: value,
      });
      expect(res.status).toBe(400);
      expect(await listIds()).toEqual([created.id]);
    });
  }

  it('accepts the allowed values and still clears priority and complexity with ""', async () => {
    const created = (await (
      await send("POST", "/api/entries", {
        content: "Aufgabe",
        type: "task",
        date: "2026-09-20",
        time: "09:05",
        priority: "high",
        complexity: "low",
      })
    ).json()) as { id: string };
    const res = await send("PUT", `/api/entries/${created.id}`, {
      status: "ongoing",
      priority: "",
      complexity: "",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      status: "ongoing",
      priority: null,
      complexity: null,
    });
  });
});

// ── Default entry time (ORGME-JOURNAL-UTC-TIME) ──

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const STORE_MODULE = fileURLToPath(
  new URL("../core/store.ts", import.meta.url),
);
const ROUTES_MODULE = fileURLToPath(new URL("./routes.ts", import.meta.url));

/**
 * `process.env.TZ` cannot be changed reliably once V8 has cached the zone, so
 * the route runs in a child process with `TZ` set before start (the pattern
 * of `shared/src/kernel/dateKey.test.ts`). The child creates one entry
 * without a time and prints the time it got, with the local clock read just
 * before and after the request.
 */
function postWithoutTimeInTz(tz: string, dataDir: string) {
  const body = `
    import express from "express";
    const { initStore, getStore } = await import(${JSON.stringify(STORE_MODULE)});
    initStore(${JSON.stringify(dataDir)});
    const { entriesRouter } = await import(${JSON.stringify(ROUTES_MODULE)});
    const app = express();
    app.use(express.json());
    app.use("/api/entries", entriesRouter);
    const server = await new Promise((r) => {
      const s = app.listen(0, "127.0.0.1", () => r(s));
    });
    const hm = () => {
      const d = new Date();
      return String(d.getHours()).padStart(2, "0") + ":" +
        String(d.getMinutes()).padStart(2, "0");
    };
    const before = hm();
    const res = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/entries",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Ohne Uhrzeit", date: "2026-09-20" }),
      },
    );
    const entry = await res.json();
    const after = hm();
    server.close();
    getStore().flushPendingSave();
    console.log(JSON.stringify({ status: res.status, time: entry.time, before, after }));
  `;
  return JSON.parse(
    execFileSync(process.execPath, ["--input-type=module", "-e", body], {
      cwd: REPO_ROOT,
      env: { ...process.env, TZ: tz },
      encoding: "utf8",
    }).trim(),
  ) as { status: number; time: string; before: string; after: string };
}

describe("ORGME-JOURNAL-UTC-TIME: an entry without a time gets the local time", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-journal-time-"));
    fs.mkdirSync(path.join(tmpDir, "journal"), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("uses the local clock in UTC+14, where the UTC time of day is always different (old: toISOString, the UTC time)", () => {
    const got = postWithoutTimeInTz("Pacific/Kiritimati", tmpDir);
    expect(got.status).toBe(201);
    expect([got.before, got.after]).toContain(got.time);
  });
});

describe("GET /api/entries with a limit for finished tasks only", () => {
  let tmpDir: string;
  let stop: () => void;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-journal-limit-"));
    const folder = path.join(tmpDir, "journal", "2026");
    fs.mkdirSync(folder, { recursive: true });
    ({ stop, baseUrl } = await startJournalServer(tmpDir));
    const { indexJournalFile } = await import("./indexer.ts");
    const days = [
      ["2026-09-01", "open"],
      ["2026-09-02", "finished"],
      ["2026-09-03", "ongoing"],
      ["2026-09-04", "finished"],
      ["2026-09-05", "finished"],
    ];
    for (const [day, status] of days) {
      const file = path.join(folder, `${day}.md`);
      fs.writeFileSync(
        file,
        `---\ndate: "${day}"\nrefs: {}\n---\n\n## 10:00 {id=${day} type=task status=${status}}\n\nx\n`,
      );
      indexJournalFile(file);
    }
  });

  afterEach(() => {
    stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it.each([
    [2, ["2026-09-05", "2026-09-04", "2026-09-03", "2026-09-01"]],
    [0, ["2026-09-03", "2026-09-01"]],
  ])(
    "answers each open task and the newest %i finished ones",
    async (limit, ids) => {
      const answer = await fetch(
        `${baseUrl}/api/entries?type=task&finishedLimit=${limit}`,
      );
      expect(
        ((await answer.json()) as { id: string }[]).map((e) => e.id),
      ).toEqual(ids);
    },
  );

  it.each(["limit=abc", "offset=-1", "finishedLimit=1.5", "limit=1&limit=2"])(
    "refuses %s with a German 400",
    async (query) => {
      const answer = await fetch(`${baseUrl}/api/entries?${query}`);
      expect(answer.status).toBe(400);
      expect((await errorBody(answer)).error).toMatch(
        /muss eine ganze Zahl ab 0 sein$/,
      );
    },
  );
});

// id: ADR-2027-01-01-rs6
describe("the length of an event", () => {
  let tmpDir: string;
  let stop: () => void;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-length-"));
    fs.mkdirSync(path.join(tmpDir, "journal"), { recursive: true });
    ({ stop, baseUrl } = await startJournalServer(tmpDir));
  });

  afterEach(() => {
    stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function send(method: string, url: string, body: object) {
    const res = await fetch(`${baseUrl}/api/entries${url}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const answer = (await res.json()) as Record<string, string | null>;
    return { status: res.status, answer };
  }

  const day = "2031-03-10";

  it("is one day for an event on another day without a time", async () => {
    const body = { content: "Urlaub", type: "event", date: day };
    const { answer } = await send("POST", "", body);
    expect(answer).toMatchObject({ duration: "1d", last_day: null });
  });

  it("puts an event on each of its days", async () => {
    const body = { content: "Urlaub", type: "event", date: day };
    await send("POST", "", { ...body, duration: "3d" });
    const found = async (date: string) => {
      const res = await fetch(`${baseUrl}/api/entries?date=${date}`);
      return ((await res.json()) as unknown[]).length;
    };
    const days = ["2031-03-09", day, "2031-03-12", "2031-03-13"];
    expect(await Promise.all(days.map(found))).toEqual([0, 1, 1, 0]);
  });

  it("refuses another form, and a length of a note", async () => {
    const event = { content: "Kino", type: "event", date: day };
    const wrong = await send("POST", "", { ...event, duration: "2h" });
    expect(wrong.status).toBe(400);
    expect(wrong.answer.error).toContain("90m");
    const note = { ...event, type: "note", duration: "90m" };
    expect((await send("POST", "", note)).status).toBe(400);
  });

  it("changes with the time, and an edit of the text keeps the event", async () => {
    const event = { content: "Kino", type: "event", date: day, time: "20:00" };
    const { answer } = await send("POST", "", event);
    const more = { time: "19:30", duration: "120m" };
    await send("PUT", `/${answer.id}`, more);
    const edited = await send("PUT", `/${answer.id}`, { content: "[ ] Kino" });
    expect(edited.answer).toMatchObject({ ...more, type: "event" });
  });
});
