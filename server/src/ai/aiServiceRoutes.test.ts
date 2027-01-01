// id: ADR-0007
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  AI_CLIENT_DIR_VARIABLE,
  OWNER_ACTION_HEADER,
} from "@rbe/orgme-contract";
import { forwardRequest } from "../subsystems/subsystemForward.ts";
import { aiServiceAccess } from "./aiService.ts";
import { AI_FAILURE_TEXT } from "./aiFailureText.ts";
import { aiServiceRouter, SETTINGS_TOO_LARGE } from "./aiServiceRoutes.ts";
import { startFakeAiService, type FakeAiService } from "./fakeAiService.ts";

/** The way of the settings page to the AI service (ADR-0007 decision 9). */

let ai: FakeAiService;
let server: Server;
let base = "";

beforeAll(async () => {
  ai = await startFakeAiService();
  const app = express();
  app.use("/api/ai/service", aiServiceRouter);
  server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}/api/ai/service`;
});

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await ai.close();
});

beforeEach(() => {
  ai.others = [];
  ai.questions = [];
});

const send = (path: string, method: string, body?: unknown) =>
  fetch(`${base}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      authorization: "Bearer of-the-browser",
      [OWNER_ACTION_HEADER]: "true",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("/api/ai/service", () => {
  it.each([
    ["GET", "/settings", undefined],
    ["PUT", "/settings", { local: null }],
    ["POST", "/settings/models", { place: "local" }],
    ["POST", "/settings/test", { place: "local" }],
    ["GET", "/settings/tools", undefined],
    ["PUT", "/settings/tools", { servers: [] }],
    ["POST", "/settings/tools/load", { id: "s1" }],
  ])("sends %s %s with the token of OrgMe", async (method, path, body) => {
    const answer = await send(path, method, body);

    expect(await answer.json()).toEqual({ route: path });
    expect(ai.others).toHaveLength(1);
    expect(ai.others[0]).toMatchObject({ method, path, body: body ?? null });
    expect(ai.others[0].headers.authorization).toBe(`Bearer ${ai.token}`);
    expect(ai.others[0].headers[OWNER_ACTION_HEADER]).toBeUndefined();
  });

  it.each([
    "/v1/chat/completions",
    "/status",
    "/settings/../v1/chat/completions",
    "/settings/%2e%2e/v1/chat/completions",
    "/settings/other",
    "/tools",
    "/tools/web_fetch",
  ])("does not let the browser reach %s", async (path) => {
    const answer = await send(path, "POST", { messages: [] });

    expect(answer.status).toBe(404);
    expect(ai.others).toHaveLength(0);
    expect(ai.questions).toHaveLength(0);
  });

  it.each([
    ["DELETE", "/settings"],
    ["POST", "/settings"],
    ["PUT", "/settings/models"],
    ["GET", "/settings/test"],
  ])("does not know %s %s", async (method, path) => {
    expect((await send(path, method)).status).toBe(404);
    expect(ai.others).toHaveLength(0);
  });

  it("refuses a body that the service would refuse for its length", async () => {
    const answer = await send("/settings", "PUT", { key: "x".repeat(65_536) });

    expect(answer.status).toBe(413);
    expect(await answer.json()).toEqual({ error: SETTINGS_TOO_LARGE });
    expect(ai.others).toHaveLength(0);
  });

  it("ends the test question when the owner leaves the page", async () => {
    ai.always = "hang";
    const gone = ai.clientGone();
    const leave = new AbortController();
    const answer = fetch(`${base}/settings/test`, {
      method: "POST",
      body: "{}",
      signal: leave.signal,
    }).catch(() => null);
    await expect.poll(() => ai.others.length).toBe(1);

    leave.abort();

    await gone;
    await answer;
    ai.always = null;
  });

  it("tells a slow answer from a missing service", async () => {
    ai.always = "hang";
    const slow = express();
    slow.get("/settings", async (req, res) => {
      const access = aiServiceAccess()!;
      await forwardRequest(
        {
          ...access,
          url: new URL(`${access.baseUrl}/settings`),
          notStarted: "missing",
          tooSlow: "slow",
          timeoutMs: 50,
        },
        req,
        res,
      );
    });
    const listener = await new Promise<Server>((resolve) => {
      const s = slow.listen(0, "127.0.0.1", () => resolve(s));
    });
    const { port } = listener.address() as AddressInfo;

    const answer = await fetch(`http://127.0.0.1:${port}/settings`);

    expect(answer.status).toBe(504);
    expect(await answer.json()).toEqual({ error: "slow" });
    ai.always = null;
    await new Promise<void>((r) => listener.close(() => r()));
  });

  it("says that the service does not run", async () => {
    const folder = process.env[AI_CLIENT_DIR_VARIABLE];
    delete process.env[AI_CLIENT_DIR_VARIABLE];
    const answer = await send("/settings", "GET");
    process.env[AI_CLIENT_DIR_VARIABLE] = folder;

    expect(answer.status).toBe(502);
    expect(await answer.json()).toEqual({
      error: AI_FAILURE_TEXT["not-started"],
    });
  });
});
