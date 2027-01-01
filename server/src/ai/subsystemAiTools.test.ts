// id: ADR-0025
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Tool } from "@rbe/orgme-contract";
import type { ConfirmAction } from "../../../lib/ai-agent-client/index.ts";
import type { SubsystemTool } from "../subsystems/subsystemTools.ts";

/**
 * Decisions 10 and 12 of ADR-0025 (W-39): a subsystem tool becomes an
 * assistant tool named `<subsystem>_<name>`. A tool that reaches the internet
 * does not run when the model calls it: it waits for the owner's „Ausführen“
 * in the dialog, and `/mcp` does not get it.
 */

const calls = vi.hoisted(() => ({
  made: [] as { tool: string; args: Record<string, unknown> }[],
}));

vi.mock("../subsystems/subsystemTools.ts", () => ({
  callSubsystemTool: async (
    _dataRoot: string,
    item: SubsystemTool,
    args: Record<string, unknown>,
  ) => {
    calls.made.push({ tool: item.tool.name, args });
    return { status: 202, text: '{"id":"job1"}' };
  },
}));

const { createSubsystemAiTools, subsystemToolKinds, WAITING_FOR_OWNER } =
  await import("./subsystemAiTools.ts");
const {
  addPendingAction,
  hostsOfArguments,
  PENDING_ACTION_TTL_MS,
  takePendingAction,
} = await import("./pendingActions.ts");
const { annotationsOf } = await import("./mcpServer.ts");

const entry = { name: "reelbox" as const, origin: "https://127.0.0.1:8787" };

function item(tool: Partial<Tool>): SubsystemTool {
  return {
    entry,
    tool: {
      name: "list_media",
      description: "Lists the files.",
      input: { type: "object", properties: {} },
      method: "GET",
      path: "/media",
      kind: "read",
      external: false,
      ...tool,
    },
  };
}

const listMedia = item({});
const download = item({
  name: "download",
  description: "Downloads an address.",
  input: {
    type: "object",
    required: ["url"],
    properties: { url: { type: "string" } },
  },
  method: "POST",
  path: "/jobs/download",
  kind: "write",
  external: true,
});

type Invokable = {
  name: string;
  description: string;
  invoke: (a: unknown) => Promise<unknown>;
};

afterEach(() => {
  calls.made.length = 0;
});

describe("createSubsystemAiTools", () => {
  it("names each tool after its subsystem and says where it comes from", () => {
    const tools = createSubsystemAiTools("/data", [listMedia, download], {
      onConfirm: () => {},
    }) as unknown as Invokable[];
    expect(tools.map((t) => t.name)).toEqual([
      "reelbox_list_media",
      "reelbox_download",
    ]);
    expect(tools[0].description).toBe("[reelbox] Lists the files.");
    expect(tools[1].description).toContain("Läuft erst, wenn der Besitzer");
  });

  it("runs a local tool at once", async () => {
    const [tool] = createSubsystemAiTools("/data", [
      listMedia,
    ]) as unknown as Invokable[];
    expect(await tool.invoke({})).toBe('{"id":"job1"}');
    expect(calls.made).toEqual([{ tool: "list_media", args: {} }]);
  });

  it("leaves out a tool that reaches the internet when there is no dialog, as for /mcp", () => {
    const tools = createSubsystemAiTools("/data", [
      listMedia,
      download,
    ]) as unknown as Invokable[];
    expect(tools.map((t) => t.name)).toEqual(["reelbox_list_media"]);
  });

  it("does not run a tool that reaches the internet: it shows the dialog and waits", async () => {
    const shown: ConfirmAction[] = [];
    const [tool] = createSubsystemAiTools("/data", [download], {
      onConfirm: (a) => shown.push(a),
    }) as unknown as Invokable[];
    const answer = await tool.invoke({
      url: "https://www.youtube.com/watch?v=x",
    });
    expect(answer).toBe(WAITING_FOR_OWNER);
    expect(calls.made).toEqual([]);
    expect(shown).toEqual([
      {
        id: expect.any(String),
        subsystem: "reelbox",
        tool: "reelbox_download",
        description: "Downloads an address.",
        args: { url: "https://www.youtube.com/watch?v=x" },
        hosts: ["www.youtube.com"],
      },
    ]);
    const run = takePendingAction(shown[0].id);
    expect(run).not.toBeNull();
    expect(await run!()).toEqual({ status: 202, text: '{"id":"job1"}' });
    expect(calls.made).toEqual([
      { tool: "download", args: { url: "https://www.youtube.com/watch?v=x" } },
    ]);
    expect(takePendingAction(shown[0].id)).toBeNull();
  });

  it("shows the hosts that the tool names when no argument holds an address", async () => {
    const shown: ConfirmAction[] = [];
    const sync = item({
      name: "sync_youtube",
      input: {
        type: "object",
        properties: { playlist: { type: "string" } },
      },
      method: "POST",
      path: "/jobs/sync",
      kind: "write",
      external: true,
      hosts: ["youtube.com"],
    });
    const [tool] = createSubsystemAiTools("/data", [sync], {
      onConfirm: (a) => shown.push(a),
    }) as unknown as Invokable[];
    await tool.invoke({ playlist: "liked" });
    await tool.invoke({ playlist: "https://m.youtube.com/playlist?list=x" });
    expect(shown.map((action) => action.hosts)).toEqual([
      ["youtube.com"],
      ["youtube.com", "m.youtube.com"],
    ]);
    expect(calls.made).toEqual([]);
  });

  it("leaves out a tool whose input schema zod cannot read", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = item({
      name: "broken",
      input: { type: "object", properties: { a: { type: "nonsense" } } },
    });
    expect(createSubsystemAiTools("/data", [broken])).toEqual([]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("reelbox_broken"));
    log.mockRestore();
  });
});

describe("MCP annotations of subsystem tools", () => {
  it("marks reads read-only, writes not, and deletes destructive", () => {
    const remove = item({ name: "remove", kind: "delete", method: "DELETE" });
    const kinds = subsystemToolKinds([listMedia, download, remove]);
    expect(annotationsOf(kinds.get("reelbox_list_media")!)).toEqual({
      readOnlyHint: true,
    });
    expect(annotationsOf(kinds.get("reelbox_download")!)).toEqual({
      readOnlyHint: false,
    });
    expect(annotationsOf(kinds.get("reelbox_remove")!)).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
    });
  });
});

describe("pending actions", () => {
  const view = {
    subsystem: "reelbox",
    tool: "reelbox_download",
    description: "d",
    args: {},
    hosts: [],
  };

  it("forgets a call after 10 minutes", () => {
    const start = 1_000_000;
    const action = addPendingAction(
      view,
      async () => ({ status: 200, text: "" }),
      start,
    );
    expect(
      takePendingAction(action.id, start + PENDING_ACTION_TTL_MS),
    ).toBeNull();
  });

  it("finds the hosts of http and https addresses only", () => {
    expect(
      hostsOfArguments({
        url: " https://example.org/a ",
        other: "http://127.0.0.1:8/x",
        file: "file:///etc/passwd",
        text: "kein Link",
        n: 3,
      }),
    ).toEqual(["example.org", "127.0.0.1"]);
  });

  it("finds the hosts of addresses in lists and objects, and of an address without its scheme", () => {
    expect(
      hostsOfArguments({
        urls: ["https://a.example/1", "https://b.example/2"],
        source: { url: "https://c.example" },
        video: "video.example/watch?v=1",
        path: "Ordner/Datei.mp4",
        file: "talk.mp4",
      }),
    ).toEqual(["a.example", "b.example", "c.example", "video.example"]);
  });
});

describe("POST /api/ai/actions/:id/confirm and /cancel", () => {
  let server: Server;
  let base: string;

  beforeEach(async () => {
    const { agentRouter } = await import("./agentRoutes.ts");
    const app = express();
    app.use(express.json());
    app.use("/api/ai", agentRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ai/actions`;
        resolve();
      });
    });
  });

  afterEach(() => {
    server.close();
  });

  const pending = () =>
    addPendingAction(
      {
        subsystem: "reelbox",
        tool: "reelbox_download",
        description: "d",
        args: { url: "https://example.org/v" },
        hosts: ["example.org"],
      },
      async () => ({
        status: 403,
        text: "reelbox antwortet mit Status 403: nein",
      }),
    );

  it("runs the call once on „Ausführen“ and answers its text", async () => {
    const action = pending();
    const first = await fetch(`${base}/${action.id}/confirm`, {
      method: "POST",
    });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({
      ok: false,
      text: "reelbox antwortet mit Status 403: nein",
    });
    const again = await fetch(`${base}/${action.id}/confirm`, {
      method: "POST",
    });
    expect(again.status).toBe(404);
    expect(((await again.json()) as { error: string }).error).toContain(
      "gibt es nicht mehr",
    );
  });

  it("drops the call on „Abbrechen“, so it cannot run later", async () => {
    const action = pending();
    const cancel = await fetch(`${base}/${action.id}/cancel`, {
      method: "POST",
    });
    expect(cancel.status).toBe(204);
    const confirm = await fetch(`${base}/${action.id}/confirm`, {
      method: "POST",
    });
    expect(confirm.status).toBe(404);
  });
});
