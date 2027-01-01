// id: ADR-0007
// id: ADR-0004
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { MockInstance } from "vitest";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { inspect } from "node:util";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import {
  AI_CLIENT_DIR_VARIABLE,
  AI_ERROR_STATUS,
  AI_URL_VARIABLE,
  type AiErrorCode,
} from "@rbe/orgme-contract";
import { AI_FAILURE_TEXT } from "./aiFailureText.ts";
import {
  LOCAL_AI,
  NO_AI,
  startFakeAiService,
  type FakeAiService,
} from "./fakeAiService.ts";

/**
 * Failures of the AI through both real pipelines (ADR-0007 decision 2): the
 * completion and the agent. Each failure has a German text of OrgMe, and the
 * token is in no answer and no log line.
 */

let ai: FakeAiService;
let app: Server;
let baseUrl = "";
let dataDir = "";
let store: import("../core/store.ts").Store;
let errorSpy: MockInstance<typeof console.error>;

async function post(url: string, body: unknown) {
  const res = await fetch(`${baseUrl}${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, text: await res.text() };
}

const messages = [{ role: "user", content: "hi" }];
const complete = () => post("/api/ai/complete", { messages });
const askAgent = () =>
  post("/api/ai/agent", { messages, threadId: "ai-failure" });
const state = async () =>
  (await fetch(`${baseUrl}/api/ai/status`)).json() as Promise<unknown>;

/** The events of an agent SSE stream. */
function agentEvents(text: string): { type: string; message?: string }[] {
  return text
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice("data: ".length)));
}

/** Everything written to `console.error` during the test, as the log shows it. */
function serverLog(): string {
  return errorSpy.mock.calls
    .flat()
    .map((a) => (typeof a === "string" ? a : inspect(a, { depth: 8 })))
    .join("\n");
}

beforeAll(async () => {
  ai = await startFakeAiService();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-ai-failures-"));
  const { initStore } = await import("../core/store.ts");
  store = initStore(dataDir);
  const { aiRouter } = await import("./routes.ts");
  const { agentRouter } = await import("./agentRoutes.ts");
  const server = express();
  server.use(express.json());
  server.use("/api/ai", aiRouter);
  server.use("/api/ai", agentRouter);
  app = http.createServer(server);
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", () => r()));
  baseUrl = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((r) => app.close(() => r()));
  await ai.close();
  store.flushPendingSave();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  ai.status = LOCAL_AI;
  ai.script = [];
  ai.questions = [];
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  expect(serverLog()).not.toContain(ai.token);
  errorSpy.mockRestore();
});

const PROVIDER_CODES = (Object.keys(AI_ERROR_STATUS) as AiErrorCode[]).filter(
  (code) => AI_ERROR_STATUS[code] === 502,
);

describe("a failure of the provider", () => {
  it.each(PROVIDER_CODES)("%s has its own text on both ways", async (code) => {
    ai.script = [
      { status: 502, code },
      { status: 502, code },
    ];

    const completion = await complete();
    const turn = await askAgent();

    expect(completion.status).toBe(502);
    expect(JSON.parse(completion.text)).toEqual({
      error: AI_FAILURE_TEXT[code],
    });
    expect(agentEvents(turn.text)).toEqual([
      { type: "error", message: AI_FAILURE_TEXT[code] },
    ]);
    expect(serverLog()).toContain(code);
    // One question is one request: no second try reaches a provider.
    expect(ai.questions).toHaveLength(2);
  });

  it("in the middle of an answer ends the stream with its text", async () => {
    ai.script = [{ answer: "Dein Dep", thenCode: "provider-error" }];

    const { text } = await askAgent();

    expect(agentEvents(text)).toEqual([
      { type: "token", content: "Dein Dep" },
      { type: "error", message: AI_FAILURE_TEXT["provider-error"] },
    ]);
  });

  it("without a known code gets the general text", async () => {
    ai.script = [{ status: 500 }];

    const { status, text } = await complete();

    expect(status).toBe(502);
    expect(JSON.parse(text)).toEqual({ error: AI_FAILURE_TEXT.other });
    expect(serverLog()).toContain("status 500");
  });
});

describe("no AI set up", () => {
  it("answers 422 on both ways and asks nothing", async () => {
    ai.status = NO_AI;
    ai.script = [{ status: 422, code: "not-set-up" }];

    const completion = await complete();
    const turn = await askAgent();

    for (const answer of [completion, turn]) {
      expect(answer.status).toBe(422);
      expect(JSON.parse(answer.text)).toEqual({
        error: AI_FAILURE_TEXT["not-set-up"],
      });
    }
    expect(ai.questions).toHaveLength(1); // the completion, which the service refused
    expect(serverLog()).toBe("");
    expect(await state()).toMatchObject({ state: "not-set-up", host: null });
  });
});

describe("the AI service is missing", () => {
  const NOT_STARTED = {
    state: "not-started",
    provider: null,
    model: null,
    host: null,
    external: false,
  };

  async function expectNotStarted() {
    const answers = [await complete(), await askAgent()];
    for (const { status, text } of answers) {
      expect(status).toBe(502);
      expect(JSON.parse(text)).toEqual({
        error: AI_FAILURE_TEXT["not-started"],
      });
    }
    expect(await state()).toEqual(NOT_STARTED);
  }

  it("because OrgMe runs without its client folder", async () => {
    const folder = process.env[AI_CLIENT_DIR_VARIABLE];
    delete process.env[AI_CLIENT_DIR_VARIABLE];
    await expectNotStarted().finally(() => {
      process.env[AI_CLIENT_DIR_VARIABLE] = folder;
    });
  });

  it("because nothing listens at its address", async () => {
    const address = process.env[AI_URL_VARIABLE];
    const probe = http.createServer();
    await new Promise<void>((r) => probe.listen(0, "127.0.0.1", () => r()));
    const { port } = probe.address() as AddressInfo;
    await new Promise<void>((r) => probe.close(() => r()));
    process.env[AI_URL_VARIABLE] = `https://127.0.0.1:${port}`;
    await expectNotStarted().finally(() => {
      process.env[AI_URL_VARIABLE] = address;
    });
  });

  it("sends the token to no address without https", async () => {
    const address = process.env[AI_URL_VARIABLE];
    process.env[AI_URL_VARIABLE] = address!.replace("https:", "http:");
    const { status } = await complete();
    process.env[AI_URL_VARIABLE] = address;
    expect(status).toBe(502);
    expect(serverLog()).toContain("is not an https address");
  });
});

describe("the AI service runs, but does not tell its state", () => {
  async function expectFailed() {
    expect(await state()).toMatchObject({ state: "failed", provider: null });
    const { status, text } = await askAgent();
    expect(status).toBe(502);
    expect(JSON.parse(text)).toEqual({ error: AI_FAILURE_TEXT.other });
    expect(ai.questions).toHaveLength(0);
  }

  it("because its certificate is not the one in the client folder", async () => {
    const { generateSelfSignedCertificate } =
      await import("../core/tlsCert.ts");
    const file = path.join(ai.folder, "cert.pem");
    const right = fs.readFileSync(file);
    fs.writeFileSync(file, generateSelfSignedCertificate().cert);
    await expectFailed().finally(() => fs.writeFileSync(file, right));
    expect(serverLog()).toContain("SELF_SIGNED_CERT");
  });

  it("because it answers with an error, which the log names once", async () => {
    await state(); // a good answer: the next failure is a new one
    ai.beforeStatus = async () => 500;
    await expectFailed().finally(() => {
      ai.beforeStatus = null;
    });
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(serverLog()).toContain("status 500");
  });
});

describe("the state of the AI", () => {
  it("names the provider, the model, and an external host", async () => {
    ai.status = {
      ready: true,
      provider: "anthropic",
      model: "claude-x",
      host: "api.anthropic.com",
      external: true,
    };
    expect(await state()).toEqual({
      state: "ready",
      provider: "anthropic",
      model: "claude-x",
      host: "api.anthropic.com",
      external: true,
    });
  });
});
