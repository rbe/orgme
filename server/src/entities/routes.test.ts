// id: ADR-0001 ADR-0006
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";
import type { ApiErrorBody } from "../../../shared/src/kernel/types.ts";
import type { Entity } from "../../../shared/src/journal/journalTypes.ts";

/**
 * HTTP integration harness for `/api/entities`.
 *
 * `core/store.ts` holds module-scoped singleton state (`initStore`), so every
 * test resets modules and points the store at a fresh `mkdtemp` dir before
 * importing the router. Mirrors `../core/store.test.ts`.
 */
async function startEntitiesServer(root: string) {
  vi.resetModules();
  fs.mkdirSync(path.join(root, "entities"), { recursive: true });
  const { initStore } = await import("../core/store.ts");
  const store = initStore(root);
  const { entitiesRouter } = await import("./routes.ts");

  const app = express();
  app.use(express.json());
  app.use("/api/entities", entitiesRouter);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}`, store };
}

describe("entity routes (integration)", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-entities-"));
    ({ server, baseUrl } = await startEntitiesServer(tmpDir));
  });

  afterEach(() => {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const post = (p: string, body: unknown) =>
    fetch(`${baseUrl}${p}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const put = (p: string, body: unknown) =>
    fetch(`${baseUrl}${p}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const get = (p: string) => fetch(`${baseUrl}${p}`);

  async function createPerson(body: Record<string, unknown>) {
    const res = await post("/api/entities", { type: "person", ...body });
    return { res, entity: (await res.json()) as Entity };
  }

  /** German, because the global write-error alert shows it. */
  it("404s for an unknown id with German copy", async () => {
    const res = await put("/api/entities/does-not-exist", { name: "Zoe" });
    expect(res.status).toBe(404);
    expect(((await res.json()) as ApiErrorBody).error).toBe(
      "Person oder Thema nicht gefunden — vermutlich zwischenzeitlich gelöscht",
    );
  });

  // ── Duplicate name (409) ──────────────────────────────────────────────────

  /**
   * Reachable by typing a name that already exists, so the body is German and
   * names the offending value and the way out.
   */
  it("409s on a duplicate name/type with German copy naming the value", async () => {
    await createPerson({ name: "Anna" });
    const res = await post("/api/entities", { name: "Anna", type: "person" });

    expect(res.status).toBe(409);
    const body = (await res.json()) as ApiErrorBody & { entity?: Entity };
    expect(body.error).toBe(
      '"Anna" existiert bereits — bitte einen anderen Namen wählen',
    );
    // The conflicting row still rides along so the client can adopt it.
    expect(body.entity?.name).toBe("Anna");
  });

  it("counts every entry of an entity, also more than 100", async () => {
    const { entity } = await createPerson({ name: "Anna" });
    const refs = JSON.stringify({ "@Anna": entity.id });
    const blocks = Array.from({ length: 120 }, (_, i) => {
      const kind = i < 5 ? "type=note status=open" : "type=task status=open";
      const head =
        i < 15
          ? kind.replace("task status=open", "task status=finished")
          : kind;
      return `## 10:00 {id=e${i} ${head}}\n\n@Anna`;
    });
    blocks.push("## 11:00 {id=gone type=task status=open deleted=1}\n\n@Anna");
    blocks.push("## 11:00 {id=run type=task status=ongoing}\n\n@Anna");
    blocks.push("## 11:00 {id=other type=task status=open}\n\nohne Name");
    const file = path.join(tmpDir, "2026-09-20.md");
    fs.writeFileSync(
      file,
      `---\ndate: "2026-09-20"\nrefs: ${refs}\n---\n\n${blocks.join("\n\n")}\n`,
    );
    const { indexJournalFile } = await import("../journal/indexer.ts");
    indexJournalFile(file);

    const answer = await (await get(`/api/entities/${entity.id}`)).json();
    expect(answer).toMatchObject({
      name: "Anna",
      counts: { entries: 121, openTasks: 106, finishedTasks: 10 },
    });
  });

  // ── An entity file of an earlier version ──────────────────────────────────

  /** Earlier versions wrote a `color` line. Such a file is still read. */
  it("reads an entity file with a `color` line and leaves the field out", async () => {
    const file = path.join(tmpDir, "entities", "old.md");
    fs.writeFileSync(
      file,
      "---\nid: old-1\ntype: person\nname: Gina\ncreated: '2026-01-01T00:00:00.000Z'\ncolor: '#123456'\n---\n\n# Gina\n",
    );
    const { indexEntityFile } = await import("../journal/indexer.ts");
    indexEntityFile(file);

    const res = await get("/api/entities/old-1");
    expect(res.status).toBe(200);
    const entity = (await res.json()) as Entity;
    expect(entity.name).toBe("Gina");
    expect(entity).not.toHaveProperty("color");
  });
});

// ── Entity writes keep the file (ORGME-MARKDOWN-ROUNDTRIP) ───────────────────
//
// Every write used to regenerate the entity file from the index row: a rename
// replaced hand-written notes with `# {name}` and dropped `aliases:` and every
// other key the app does not model.

describe("entity writes keep what the owner wrote into the file", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-entities-rt-"));
    ({ server, baseUrl } = await startEntitiesServer(tmpDir));
  });

  afterEach(() => {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const send = (method: string, url: string, body?: unknown) =>
    fetch(`${baseUrl}${url}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  /** A person created through the API, then annotated by hand in an editor. */
  async function handEditedPerson(): Promise<{ id: string; file: string }> {
    const created = (await (
      await send("POST", "/api/entities", {
        type: "person",
        name: "Clara",
      })
    ).json()) as Entity;
    const file = path.join(tmpDir, "entities", `${created.id}.md`);
    const text = fs
      .readFileSync(file, "utf8")
      .replace("name:", "aliases:\n  - CK\ncolor: '#123456'\nname:")
      .replace(
        "# Clara",
        "# Clara\n\nKennengelernt 2019. Mag keinen Koriander.",
      );
    fs.writeFileSync(file, text);
    return { id: created.id, file };
  }

  it("a rename keeps the notes and aliases", async () => {
    const { id, file } = await handEditedPerson();

    expect(
      (await send("PUT", `/api/entities/${id}`, { name: "Clara K." })).status,
    ).toBe(200);

    const { readEntityFile } = await import("../journal/markdown.ts");
    const e = readEntityFile(file) as ReturnType<typeof readEntityFile> & {
      aliases?: string[];
    };
    expect(e.name).toBe("Clara K.");
    expect(e.aliases).toEqual(["CK"]);
    expect(e.body).toBe(
      "# Clara K.\n\nKennengelernt 2019. Mag keinen Koriander.",
    );
  });

  it("delete and restore keep the notes, the aliases and an unknown key", async () => {
    const { id, file } = await handEditedPerson();

    expect((await send("DELETE", `/api/entities/${id}`)).status).toBe(200);
    expect(fs.readFileSync(file, "utf8")).toContain("deleted: true");
    expect((await send("POST", `/api/entities/${id}/restore`)).status).toBe(
      200,
    );

    const { readEntityFile } = await import("../journal/markdown.ts");
    const e = readEntityFile(file) as ReturnType<typeof readEntityFile> & {
      aliases?: string[];
    };
    expect(e.deleted).toBe(false);
    expect(e).toMatchObject({ color: "#123456" });
    expect(e.aliases).toEqual(["CK"]);
    expect(e.body).toContain("Mag keinen Koriander.");
  });
});
