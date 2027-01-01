// id: ADR-0025
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server as HttpsServer } from "node:https";
import type { Tool } from "@rbe/orgme-contract";
import { listenHttps, writeSubsystemCertificate } from "./httpsTestServer.ts";
import {
  callSubsystemTool,
  enabledSubsystemTools,
  MAX_TOOL_ANSWER_CHARS,
  type SubsystemTool,
} from "./subsystemTools.ts";

/**
 * Decision 10 of ADR-0025 with rule 17 of rbe/orgme-contract (W-39): OrgMe
 * asks `GET /tools` of each listed subsystem whose switch is on and whose
 * health says `"tools": true`, and calls a tool with the token.
 */

const TOKEN = "d".repeat(64);

const listMedia: Tool = {
  name: "list_media",
  description: "Lists the files.",
  input: { type: "object", properties: {} },
  method: "GET",
  path: "/media",
  kind: "read",
  external: false,
};

const readTranscript: Tool = {
  name: "read_transcript",
  description: "One transcript.",
  input: {
    type: "object",
    required: ["path"],
    properties: { path: { type: "string" } },
  },
  method: "GET",
  path: "/transcripts/text",
  kind: "read",
  external: false,
};

const jobState: Tool = {
  ...listMedia,
  name: "job_state",
  input: {
    type: "object",
    required: ["id"],
    properties: { id: { type: "string" } },
  },
  path: "/jobs/{id}",
};

const download: Tool = {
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
};

interface FakeTools {
  announces: boolean;
  tools: unknown;
  requests: string[];
  bodies: unknown[];
  authorizations: (string | undefined)[];
}

function fakeReelbox(fake: FakeTools): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    fake.requests.push(`${req.method} ${req.url}`);
    fake.authorizations.push(req.headers.authorization);
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      res.status(401).json({ error: "Token fehlt" });
      return;
    }
    next();
  });
  app.get("/health", (_req, res) => {
    const health = { name: "reelbox", version: "1.4.0", contract: 4 };
    res.json(fake.announces ? { ...health, tools: true } : health);
  });
  app.get("/tools", (_req, res) => {
    res.json(fake.tools);
  });
  app.get("/media", (_req, res) => {
    res.json({ items: [{ path: "a.mp4" }] });
  });
  app.get("/transcripts/text", (req, res) => {
    res.json({ text: `Text von ${String(req.query.path)}` });
  });
  app.get("/jobs/:id", (req, res) => {
    res.json({ id: req.params.id, state: "done" });
  });
  app.get("/long", (_req, res) => {
    res.type("text/plain").send("x".repeat(MAX_TOOL_ANSWER_CHARS + 5));
  });
  app.delete("/jobs/:id", (_req, res) => {
    res.status(204).end();
  });
  app.post("/jobs/download", (req, res) => {
    fake.bodies.push(req.body);
    res.status(403).json({ error: "The host example.org is not in the list." });
  });
  return app;
}

function newFake(over: Partial<FakeTools> = {}): FakeTools {
  return {
    announces: true,
    tools: { tools: [listMedia, readTranscript, jobState, download] },
    requests: [],
    bodies: [],
    authorizations: [],
    ...over,
  };
}

describe("subsystem tools", () => {
  let dataRoot: string;
  const servers: HttpsServer[] = [];

  const startReelbox = async (fake: FakeTools) => {
    const { server, origin, cert } = await listenHttps(fakeReelbox(fake));
    servers.push(server);
    writeSubsystemCertificate(dataRoot, "reelbox", cert);
    fs.writeFileSync(path.join(dataRoot, "reelbox", "token"), `${TOKEN}\n`, {
      mode: 0o600,
    });
    fs.writeFileSync(
      path.join(dataRoot, "subsystems.json"),
      JSON.stringify({ subsystems: [{ name: "reelbox", url: origin }] }),
    );
  };
  const reelboxTool = async (tool: Tool): Promise<SubsystemTool> => {
    const items = await enabledSubsystemTools(dataRoot, { reelbox: true });
    const item = items.find((i) => i.tool.name === tool.name);
    if (!item) throw new Error(`no tool ${tool.name}`);
    return item;
  };

  beforeEach(() => {
    dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-tools-"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const s of servers.splice(0)) s.close();
    fs.rmSync(dataRoot, { recursive: true, force: true });
  });

  it("lists the tools of a subsystem whose switch is on, with its token", async () => {
    const fake = newFake();
    await startReelbox(fake);
    const items = await enabledSubsystemTools(dataRoot, { reelbox: true });
    expect(items.map((i) => `${i.entry.name}:${i.tool.name}`)).toEqual([
      "reelbox:list_media",
      "reelbox:read_transcript",
      "reelbox:job_state",
      "reelbox:download",
    ]);
    expect(fake.authorizations.every((a) => a === `Bearer ${TOKEN}`)).toBe(
      true,
    );
  });

  it("asks nothing of a subsystem whose switch is off", async () => {
    const fake = newFake();
    await startReelbox(fake);
    expect(await enabledSubsystemTools(dataRoot, {})).toEqual([]);
    expect(await enabledSubsystemTools(dataRoot, { reelbox: false })).toEqual(
      [],
    );
    expect(fake.requests).toEqual([]);
  });

  it("gives no tools when the health does not announce them", async () => {
    const fake = newFake({ announces: false });
    await startReelbox(fake);
    expect(await enabledSubsystemTools(dataRoot, { reelbox: true })).toEqual(
      [],
    );
    expect(fake.requests).toEqual(["GET /health"]);
  });

  it("gives no tools and names the subsystem in the log when the list breaks rule 17", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await startReelbox(newFake({ tools: { tools: [{ name: "Bad" }] } }));
    expect(await enabledSubsystemTools(dataRoot, { reelbox: true })).toEqual(
      [],
    );
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("reelbox gives no tools: tools[0].name"),
    );
  });

  it("gives no tools of a subsystem that has not started", async () => {
    fs.writeFileSync(
      path.join(dataRoot, "subsystems.json"),
      JSON.stringify({ subsystems: [{ name: "reelbox" }] }),
    );
    expect(await enabledSubsystemTools(dataRoot, { reelbox: true })).toEqual(
      [],
    );
  });

  it("calls a GET tool with its arguments in the path and the query", async () => {
    const fake = newFake();
    await startReelbox(fake);
    const transcript = await callSubsystemTool(
      dataRoot,
      await reelboxTool(readTranscript),
      { path: "a/Talk.mp4" },
    );
    expect(transcript).toEqual({
      status: 200,
      text: JSON.stringify({ text: "Text von a/Talk.mp4" }),
    });
    const job = await callSubsystemTool(dataRoot, await reelboxTool(jobState), {
      id: "abc",
    });
    expect(JSON.parse(job.text)).toEqual({ id: "abc", state: "done" });
    expect(fake.requests).toContain("GET /transcripts/text?path=a%2FTalk.mp4");
    expect(fake.requests).toContain("GET /jobs/abc");
  });

  it("sends the arguments of a POST tool as JSON and names the error of the subsystem", async () => {
    const fake = newFake();
    await startReelbox(fake);
    const answer = await callSubsystemTool(
      dataRoot,
      await reelboxTool(download),
      { url: "https://example.org/v" },
    );
    expect(fake.bodies).toEqual([{ url: "https://example.org/v" }]);
    expect(answer).toEqual({
      status: 403,
      text: "reelbox antwortet mit Status 403: The host example.org is not in the list.",
    });
  });

  it("says that a call is done when the subsystem answers without a body", async () => {
    await startReelbox(newFake());
    const item = await reelboxTool(jobState);
    const forget: SubsystemTool = {
      ...item,
      tool: { ...item.tool, method: "DELETE", kind: "delete" },
    };
    expect(await callSubsystemTool(dataRoot, forget, { id: "abc" })).toEqual({
      status: 204,
      text: "Erledigt.",
    });
  });

  it("cuts a long answer", async () => {
    await startReelbox(newFake());
    const item = await reelboxTool(listMedia);
    const long = { ...item, tool: { ...item.tool, path: "/long" } };
    const answer = await callSubsystemTool(dataRoot, long, {});
    expect(answer.text.endsWith(" [gekürzt]")).toBe(true);
    expect(answer.text.length).toBe(
      MAX_TOOL_ANSWER_CHARS + " [gekürzt]".length,
    );
  });

  it("answers a German line when the subsystem has stopped or an argument is missing", async () => {
    await startReelbox(newFake());
    const item = await reelboxTool(jobState);
    expect((await callSubsystemTool(dataRoot, item, {})).status).toBe(400);
    for (const s of servers.splice(0)) s.close();
    expect(await callSubsystemTool(dataRoot, item, { id: "x" })).toEqual({
      status: 502,
      text: "reelbox antwortet nicht.",
    });
    fs.rmSync(path.join(dataRoot, "reelbox", "tls"), { recursive: true });
    expect(await callSubsystemTool(dataRoot, item, { id: "x" })).toEqual({
      status: 502,
      text: "reelbox ist nicht gestartet.",
    });
  });
});
