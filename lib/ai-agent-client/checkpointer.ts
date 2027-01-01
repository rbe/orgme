import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { MemorySaver } from "@langchain/langgraph";
import type {
  BaseCheckpointSaver,
  Checkpoint,
  CheckpointMetadata,
} from "@langchain/langgraph";
import type { RunnableConfig } from "@langchain/core/runnables";

/**
 * Agent threads as one JSON file each (ORGME-SEA-AGENT-THREADS, owner
 * decision 2026-11-18).
 *
 * The SQLite saver needed `better-sqlite3`'s native addon, which neither the
 * server bundle nor the container image (one bundle, no `node_modules`) could
 * load: threads fell back to memory and were lost on every restart. Plain
 * files work wherever Node does and match how OrgMe stores everything else
 * (ADR-0002).
 *
 * Deliberately small: `MemorySaver` keeps doing all checkpoint logic, and this
 * class only writes the touched thread to `<dir>/<sha256(threadId)>.json`
 * after each change and reads every file back once at start. The file name is
 * a hash, so a client-supplied thread id never becomes a path.
 */
type PendingWrite = Parameters<MemorySaver["putWrites"]>[1][number];

class JsonFileSaver extends MemorySaver {
  constructor(private readonly dir: string) {
    super();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith(".json")) continue;
      try {
        this.load(JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")));
      } catch (err) {
        // One damaged thread must not cost the others, or the server start.
        console.warn(`[agent] skipping unreadable thread file ${name}:`, err);
      }
    }
  }

  async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
  ): Promise<RunnableConfig> {
    const next = await super.put(config, checkpoint, metadata);
    this.save(String(config.configurable?.thread_id));
    return next;
  }

  async putWrites(
    config: RunnableConfig,
    writes: PendingWrite[],
    taskId: string,
  ): Promise<void> {
    await super.putWrites(config, writes, taskId);
    this.save(String(config.configurable?.thread_id));
  }

  async deleteThread(threadId: string): Promise<void> {
    await super.deleteThread(threadId);
    fs.rmSync(this.fileFor(threadId), { force: true });
  }

  private fileFor(threadId: string): string {
    const hash = createHash("sha256").update(threadId).digest("hex");
    return path.join(this.dir, `${hash}.json`);
  }

  /** Write one thread's checkpoints and pending writes, atomically. */
  private save(threadId: string): void {
    const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");
    const storage: ThreadFile["storage"] = {};
    for (const [ns, byId] of Object.entries(this.storage[threadId] ?? {})) {
      storage[ns] = {};
      for (const [id, [cp, meta, parent]] of Object.entries(byId)) {
        storage[ns][id] = [b64(cp), b64(meta), parent];
      }
    }
    const writes: ThreadFile["writes"] = {};
    for (const [key, inner] of Object.entries(this.writes)) {
      if (JSON.parse(key)[0] !== threadId) continue;
      writes[key] = {};
      for (const [k, [task, channel, value]] of Object.entries(inner)) {
        writes[key][k] = [task, channel, b64(value)];
      }
    }
    const file = this.fileFor(threadId);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify({ threadId, storage, writes } satisfies ThreadFile),
      { mode: 0o600 },
    );
    fs.renameSync(tmp, file);
  }

  private load(data: ThreadFile): void {
    const bytes = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
    const byNs: (typeof this.storage)[string] = {};
    for (const [ns, byId] of Object.entries(data.storage)) {
      byNs[ns] = {};
      for (const [id, [cp, meta, parent]] of Object.entries(byId)) {
        // JSON turns a missing parent (`undefined`) into `null`; MemorySaver
        // reads any non-`undefined` parent as an id, so restore it exactly.
        byNs[ns][id] = [bytes(cp), bytes(meta), parent ?? undefined];
      }
    }
    this.storage[data.threadId] = byNs;
    for (const [key, inner] of Object.entries(data.writes)) {
      this.writes[key] = {};
      for (const [k, [task, channel, value]] of Object.entries(inner)) {
        this.writes[key][k] = [task, channel, bytes(value)];
      }
    }
  }
}

/** One thread's file: `MemorySaver`'s two maps for that thread, base64 bytes. */
interface ThreadFile {
  threadId: string;
  storage: Record<
    string,
    Record<string, [string, string, string | null | undefined]>
  >;
  writes: Record<string, Record<string, [string, string, string]>>;
}

/** One checkpointer per directory for the life of the process. */
const byDir = new Map<string, BaseCheckpointSaver>();

/**
 * Create a checkpointer.
 * - No directory → in-memory (lost on restart, for ephemeral sessions)
 * - Directory → one JSON file per thread there (survives restarts)
 *
 * The same directory returns the same instance, so every request of a thread
 * sees the turns before it.
 */
export function createCheckpointer(dir?: string): BaseCheckpointSaver {
  if (!dir) return new MemorySaver();
  let saver = byDir.get(dir);
  if (!saver) {
    saver = new JsonFileSaver(dir);
    byDir.set(dir, saver);
  }
  return saver;
}
