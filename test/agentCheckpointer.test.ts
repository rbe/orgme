// id: ADR-0007
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseCheckpointSaver } from "@langchain/langgraph";

/**
 * `createCheckpointer` (lib/ai-agent-client/checkpointer.ts) keeps each agent
 * thread in one JSON file under the data root (ORGME-SEA-AGENT-THREADS, owner
 * decision 2026-11-18). The SQLite saver needed `better-sqlite3`'s native
 * addon, which the container image (no
 * `node_modules`) could not load, so threads fell back to memory and were lost
 * on every restart.
 */

const dirs: string[] = [];
const tmpDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-threads-"));
  dirs.push(dir);
  return path.join(dir, ".agent-threads");
};

afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

/** A fresh module instance: what a server restart sees. */
async function load() {
  vi.resetModules();
  return import("../lib/ai-agent-client/checkpointer.ts");
}

const configFor = (threadId: string) => ({
  configurable: { thread_id: threadId, checkpoint_ns: "" },
});

async function saveTurn(saver: BaseCheckpointSaver, threadId: string) {
  const next = await saver.put(
    configFor(threadId),
    {
      v: 1,
      id: "cp1",
      ts: "2026-11-19T10:00:00.000Z",
      channel_values: { messages: ["Hallo"] },
      channel_versions: {},
      versions_seen: {},
    },
    { source: "input", step: -1, parents: {} },
    {},
  );
  await saver.putWrites(next, [["messages", "Antwort"]], "task-1");
}

describe("createCheckpointer (ORGME-SEA-AGENT-THREADS)", () => {
  it("returns one saver per directory", async () => {
    const { createCheckpointer } = await load();
    const dir = tmpDir();
    expect(createCheckpointer(dir)).toBe(createCheckpointer(dir));
  });

  it("keeps a thread, with its pending writes, across a restart", async () => {
    const dir = tmpDir();
    await saveTurn((await load()).createCheckpointer(dir), "t1");

    const restarted = (await load()).createCheckpointer(dir);
    const tuple = await restarted.getTuple(configFor("t1"));

    expect(tuple?.checkpoint.id).toBe("cp1");
    expect(tuple?.checkpoint.channel_values).toEqual({ messages: ["Hallo"] });
    expect(tuple?.pendingWrites).toEqual([["task-1", "messages", "Antwort"]]);
  });

  it("deletes the thread's file with the thread", async () => {
    const dir = tmpDir();
    const saver = (await load()).createCheckpointer(dir);
    await saveTurn(saver, "t1");
    await saveTurn(saver, "t2");
    expect(fs.readdirSync(dir)).toHaveLength(2);

    await saver.deleteThread("t1");

    expect(fs.readdirSync(dir)).toHaveLength(1);
    const restarted = (await load()).createCheckpointer(dir);
    expect(await restarted.getTuple(configFor("t1"))).toBeUndefined();
    expect(await restarted.getTuple(configFor("t2"))).toBeDefined();
  });

  it("names files by a hash, so a thread id never becomes a path", async () => {
    const dir = tmpDir();
    await saveTurn((await load()).createCheckpointer(dir), "../../escape");

    const files = fs.readdirSync(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f]{64}\.json$/);
    expect(fs.existsSync(path.join(dir, "..", "..", "escape"))).toBe(false);
  });

  it("skips a damaged thread file with a warning and keeps the others", async () => {
    const dir = tmpDir();
    await saveTurn((await load()).createCheckpointer(dir), "good");
    fs.writeFileSync(path.join(dir, `${"0".repeat(64)}.json`), "{ kaputt");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const restarted = (await load()).createCheckpointer(dir);

    expect(await restarted.getTuple(configFor("good"))).toBeDefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
