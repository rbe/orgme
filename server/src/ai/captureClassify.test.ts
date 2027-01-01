// id: ADR-0007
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
import express from "express";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { startFakeAiService, type FakeAiService } from "./fakeAiService.ts";
import type { Server } from "http";
import {
  captureClassifyPrompt,
  parseCaptureClassification,
} from "./captureClassify.ts";

/**
 * AI type detection for the capture bar (ADR-0007 decision 10). The route
 * tests run the real pipeline against a stub OpenAI-compatible server on
 * 127.0.0.1; nothing between the route and `fetch` is mocked.
 */

describe("parseCaptureClassification", () => {
  it("reads an event with its day and time", () => {
    expect(
      parseCaptureClassification(
        '{"type":"event","date":"2026-11-27","time":"10:00","deadline":null}',
      ),
    ).toEqual({ type: "event", date: "2026-11-27", time: "10:00" });
  });

  it("reads an event without a time", () => {
    expect(
      parseCaptureClassification(
        '{"type":"event","date":"2026-11-27","time":null}',
      ),
    ).toEqual({ type: "event", date: "2026-11-27" });
  });

  it("rejects an event without a valid day", () => {
    expect(
      parseCaptureClassification('{"type":"event","date":null}'),
    ).toBeNull();
    expect(
      parseCaptureClassification('{"type":"event","date":"morgen"}'),
    ).toBeNull();
  });

  it("drops a time that is not HH:MM", () => {
    expect(
      parseCaptureClassification(
        '{"type":"event","date":"2026-11-27","time":"10 Uhr"}',
      ),
    ).toEqual({ type: "event", date: "2026-11-27" });
  });

  it("reads a task with and without a Frist", () => {
    expect(
      parseCaptureClassification('{"type":"task","deadline":"2026-11-30"}'),
    ).toEqual({ type: "task", deadline: "2026-11-30" });
    expect(
      parseCaptureClassification(
        '{"type":"task","deadline":null,"repeat":"1m"}',
      ),
    ).toEqual({ type: "task", repeat: "1m" });
    expect(
      parseCaptureClassification('{"type":"task","repeat":"often"}'),
    ).toEqual({ type: "task" });
    expect(
      parseCaptureClassification('{"type":"task","deadline":"Freitag"}'),
    ).toEqual({ type: "task" });
  });

  it("gives a note no day, time or Frist", () => {
    expect(
      parseCaptureClassification(
        '{"type":"note","date":"2026-11-27","deadline":"2026-11-30"}',
      ),
    ).toEqual({ type: "note" });
  });

  it("ignores a thinking block and a code fence around the JSON", () => {
    const reply =
      '<think>{"type":"note"} maybe?</think>\n```json\n{"type":"task","deadline":null}\n```';
    expect(parseCaptureClassification(reply)).toEqual({ type: "task" });
  });

  it("reads a request for the assistant without day, time or Frist", () => {
    expect(
      parseCaptureClassification(
        '{"type":"request","date":"2026-11-27","deadline":"2026-11-30"}',
      ),
    ).toEqual({ type: "request" });
  });

  it("answers null for an unknown type or no JSON", () => {
    expect(parseCaptureClassification('{"type":"meeting"}')).toBeNull();
    expect(parseCaptureClassification("Das ist ein Termin.")).toBeNull();
    expect(parseCaptureClassification("{type: event}")).toBeNull();
  });
});

describe("captureClassifyPrompt", () => {
  it("names today's local date and weekday", () => {
    const prompt = captureClassifyPrompt(new Date(2026, 10, 26, 17, 0));
    expect(prompt).toContain("Today is Donnerstag, 2026-11-26.");
  });

  it("offers the type request and keeps asks to create an entry out of it", () => {
    const prompt = captureClassifyPrompt(new Date(2026, 10, 26, 17, 0));
    expect(prompt).toContain('"type":"note|task|event|request"');
    expect(prompt).toContain(
      "A text that asks to create a note, task or event is not a request",
    );
  });
});

describe("POST /api/entries with classify", () => {
  let ai: FakeAiService;
  let app: Server;
  let baseUrl = "";
  let dataDir = "";
  let store: import("../core/store.ts").Store;

  async function listen(server: Server): Promise<number> {
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve()),
    );
    return (server.address() as AddressInfo).port;
  }

  async function capture(body: Record<string, unknown>) {
    const res = await fetch(`${baseUrl}/api/entries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return {
      status: res.status,
      entry: (await res.json()) as {
        type: string;
        date: string;
        time: string | null;
        deadline: string | null;
        detectedByAi: boolean;
      },
    };
  }

  beforeAll(async () => {
    ai = await startFakeAiService();
    vi.resetModules();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-capture-ai-"));
    const { initStore } = await import("../core/store.ts");
    store = initStore(dataDir);

    const { entriesRouter } = await import("../journal/routes.ts");
    const { apiErrorHandler } = await import("../core/errorHandler.ts");
    const server = express();
    server.use(express.json());
    server.use("/api/entries", entriesRouter);
    server.use(apiErrorHandler);
    app = http.createServer(server);
    baseUrl = `http://127.0.0.1:${await listen(app)}`;
  });

  afterAll(async () => {
    await new Promise<void>((r) => app.close(() => r()));
    await ai.close();
    store.flushPendingSave();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    ai.questions = [];
    ai.script = [];
    store.setSetting("aiCaptureClassify", "true");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("saves an event on the day and at the time the AI read", async () => {
    ai.script = [
      {
        answer: '{"type":"event","date":"2026-11-27","time":"10:00"}',
      },
    ];
    const { status, entry } = await capture({
      content: "morgen 10 Uhr Zahnarzt",
      classify: true,
    });
    expect(status).toBe(201);
    expect(entry).toMatchObject({
      type: "event",
      date: "2026-11-27",
      time: "10:00",
      detectedByAi: true,
    });
    expect(
      fs.existsSync(path.join(dataDir, "journal", "2026", "2026-11-27.md")),
    ).toBe(true);
    expect(ai.questions).toHaveLength(1);
    expect(ai.questions[0].body.messages.at(-1)).toEqual({
      role: "user",
      content: "morgen 10 Uhr Zahnarzt",
    });
  });

  it("saves a task with the Frist the AI read", async () => {
    ai.script = [{ answer: '{"type":"task","deadline":"2026-11-30"}' }];
    const { entry } = await capture({
      content: "Steuererklärung abgeben bis Montag",
      classify: true,
    });
    expect(entry).toMatchObject({
      type: "task",
      deadline: "2026-11-30",
      detectedByAi: true,
    });
  });

  it("keeps a Frist the user typed", async () => {
    ai.script = [{ answer: '{"type":"task","deadline":"2026-11-30"}' }];
    const { entry } = await capture({
      content: "Steuer",
      deadline: "2026-12-01",
      classify: true,
      type: "task",
    });
    expect(entry.deadline).toBe("2026-12-01");
    expect(ai.questions).toHaveLength(0);
  });

  it("saves nothing and answers request when the AI reads a request", async () => {
    const journalText = () => {
      const dir = path.join(dataDir, "journal");
      if (!fs.existsSync(dir)) return "";
      return (fs.readdirSync(dir, { recursive: true }) as string[])
        .map((f) => path.join(dir, f))
        .filter((f) => f.endsWith(".md"))
        .sort()
        .map((f) => fs.readFileSync(f, "utf8"))
        .join("\n");
    };
    const before = journalText();
    ai.script = [{ answer: '{"type":"request"}' }];
    const res = await fetch(`${baseUrl}/api/entries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: "Lade https://example.org/v mit reelbox herunter",
        classify: true,
      }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ request: true });
    expect(journalText()).toBe(before);
  });

  it("does not ask the AI when the capture bar sends a type marker", async () => {
    const { entry } = await capture({
      content: "event: Zahnarzt",
      type: "event",
      classify: true,
    });
    expect(entry).toMatchObject({ type: "event", detectedByAi: false });
    expect(ai.questions).toHaveLength(0);
  });

  it("does not ask the AI while the switch is off", async () => {
    store.setSetting("aiCaptureClassify", "false");
    const { entry } = await capture({
      content: "morgen 10 Uhr Zahnarzt",
      classify: true,
    });
    expect(entry).toMatchObject({ type: "note", detectedByAi: false });
    expect(ai.questions).toHaveLength(0);
  });

  it("does not ask the AI for a request without classify", async () => {
    const { entry } = await capture({ content: "morgen 10 Uhr Zahnarzt" });
    expect(entry).toMatchObject({ type: "note", detectedByAi: false });
    expect(ai.questions).toHaveLength(0);
  });

  it("saves with the fixed rules when the provider fails", async () => {
    ai.script = [{ status: 502, code: "unreachable" }];
    const { status, entry } = await capture({
      content: "morgen 10 Uhr Zahnarzt",
      classify: true,
    });
    expect(status).toBe(201);
    expect(entry).toMatchObject({ type: "note", detectedByAi: false });
  });

  it("saves with the fixed rules when the reply is unreadable", async () => {
    ai.script = [{ answer: "Ich glaube, das ist ein Termin." }];
    const { entry } = await capture({
      content: "morgen 10 Uhr Zahnarzt",
      classify: true,
    });
    expect(entry).toMatchObject({ type: "note", detectedByAi: false });
    // The reply quotes the user's text, so no log line carries it.
    const logged = JSON.stringify(
      (console.warn as unknown as { mock: { calls: unknown[] } }).mock.calls,
    );
    expect(logged).not.toContain("Zahnarzt");
  });

  it("saves nothing and ends the provider call when the capture bar stops", async () => {
    ai.script = ["hang"];
    const providerClosed = ai.clientGone();
    const stop = new AbortController();
    const sent = fetch(`${baseUrl}/api/entries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "Gestoppte Eingabe", classify: true }),
      signal: stop.signal,
    });
    await vi.waitFor(() => expect(ai.questions).toHaveLength(1));

    stop.abort();
    await expect(sent).rejects.toThrow();
    await providerClosed;
    // The route returns after the provider call; give it that turn.
    await new Promise((r) => setTimeout(r, 50));

    const journal = fs
      .readdirSync(dataDir, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".md"))
      .map((f) => fs.readFileSync(path.join(dataDir, f), "utf8"))
      .join("\n");
    expect(journal).not.toContain("Gestoppte Eingabe");
    expect(console.error).not.toHaveBeenCalled();
  });

  it("answers null when the provider does not answer in time", async () => {
    ai.script = ["hang"];
    const { classifyCapture } = await import("./captureClassify.ts");
    const started = Date.now();
    const result = await classifyCapture("morgen Zahnarzt", new Date(), 200);
    expect(result).toBeNull();
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
