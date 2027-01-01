/**
 * Test helper: the AI service of rbe/orgme-ai as OrgMe sees it (rule 18 of
 * rbe/orgme-contract), on a free port of 127.0.0.1 with a certificate of its
 * own. It answers from a script and records each question. It sets the
 * environment variables that name the service, and `close` removes them.
 */

import crypto from "node:crypto";
import { EventEmitter, once } from "node:events";
import fs from "node:fs";
import https from "node:https";
import type { IncomingHttpHeaders, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import {
  AI_CHAT_PATH,
  AI_CLIENT_CERT_FILE,
  AI_CLIENT_DIR_VARIABLE,
  AI_STATUS_PATH,
  AI_URL_VARIABLE,
  TOOLS_PATH,
  TOKEN_FILE_NAME,
  type AiStatus,
  type Tool,
} from "@rbe/orgme-contract";
import { generateSelfSignedCertificate } from "../core/tlsCert.ts";

export type FakeReply =
  | { answer: string; thinking?: string }
  | { tool: string; args: Record<string, unknown> }
  /** An answer with this status and code, before a stream starts. */
  | { status: number; code?: string }
  /** The error event in the middle of a stream. */
  | { answer: string; thenCode: string }
  /** The first part of a stream, and then nothing. */
  | { answer: string; thenHang: true }
  | "hang";

interface SeenMessage {
  role: string;
  content: string | null;
  tool_call_id?: string;
}

export interface SeenRequest {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: {
    messages: SeenMessage[];
    tools?: { function: { name: string } }[];
    stream?: boolean;
    think?: boolean;
    [field: string]: unknown;
  };
}

export const LOCAL_AI: AiStatus = {
  ready: true,
  provider: "ollama",
  model: "llama3",
  host: "localhost:11434",
  external: false,
};

export const NO_AI: AiStatus = {
  ready: false,
  provider: null,
  model: null,
  host: null,
  external: false,
};

export interface FakeAiService {
  /** The requests of `POST /v1/chat/completions`. */
  questions: SeenRequest[];
  /** The requests of all other routes but `/status`. */
  others: SeenRequest[];
  status: AiStatus;
  /** Runs before the answer of `/status`, so a test can let it wait or fail. */
  beforeStatus: (() => Promise<number>) | null;
  /** The answer of `GET /tools`. Null is a service of an older version, which has no such route. */
  tools: Tool[] | null;
  /** The requests of `POST /tools/{name}`. */
  toolCalls: SeenRequest[];
  /** The answer to each call of a tool. */
  toolReply: { status: number; body: unknown } | "hang";
  /** The next answers. After them comes `{ answer: "Fertig." }`. */
  script: FakeReply[];
  /** When set, the answer to every question. `hang` also holds the settings routes. */
  always: FakeReply | null;
  token: string;
  folder: string;
  /** Resolves when the client of a question that waits goes away. */
  clientGone: () => Promise<unknown>;
  close: () => Promise<void>;
}

const chunkOf = (
  id: string,
  delta: Record<string, unknown>,
  finish: string | null,
) =>
  `data: ${JSON.stringify({
    id,
    object: "chat.completion.chunk",
    created: 1764115200,
    model: "llama3",
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;

type Answer = Exclude<FakeReply, "hang" | { status: number }>;

function messageOf(reply: Answer): Record<string, unknown> {
  if ("tool" in reply)
    return {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          index: 0,
          id: `call_${crypto.randomUUID()}`,
          type: "function",
          function: { name: reply.tool, arguments: JSON.stringify(reply.args) },
        },
      ],
    };
  return { role: "assistant", content: reply.answer };
}

function sendStream(res: ServerResponse, reply: Answer): void {
  // Each answer has its own id: a thread replaces a message with the same id.
  const id = `chatcmpl-${crypto.randomUUID()}`;
  res.writeHead(200, { "content-type": "text/event-stream" });
  if ("thinking" in reply && reply.thinking)
    res.write(
      chunkOf(
        id,
        { role: "assistant", reasoning_content: reply.thinking },
        null,
      ),
    );
  res.write(chunkOf(id, messageOf(reply), null));
  if ("thenHang" in reply) return;
  if ("thenCode" in reply) {
    const error = { message: "failed", code: reply.thenCode };
    res.end(`data: ${JSON.stringify({ error })}\n\n`);
    return;
  }
  res.write(chunkOf(id, {}, "tool" in reply ? "tool_calls" : "stop"));
  res.end("data: [DONE]\n\n");
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function sendReply(res: ServerResponse, reply: FakeReply, stream: boolean) {
  if (reply === "hang") return;
  if ("status" in reply)
    sendJson(res, reply.status, { error: "failed", code: reply.code });
  else if (stream) sendStream(res, reply);
  else
    sendJson(res, 200, {
      model: "llama3",
      choices: [{ message: messageOf(reply), finish_reason: "stop" }],
    });
}

export async function startFakeAiService(): Promise<FakeAiService> {
  const token = crypto.randomBytes(32).toString("hex");
  const { cert, key } = generateSelfSignedCertificate();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-ai-client-"));
  fs.writeFileSync(path.join(folder, TOKEN_FILE_NAME), `${token}\n`);
  fs.writeFileSync(path.join(folder, AI_CLIENT_CERT_FILE), cert);
  const gone = new EventEmitter();

  const server = https.createServer({ cert, key }, async (req, res) => {
    let text = "";
    for await (const part of req) text += String(part);
    const { method = "", url = "", headers } = req;
    if (headers.authorization !== `Bearer ${token}`) {
      sendJson(res, 401, { error: "The token is missing or wrong." });
      return;
    }
    if (url === AI_STATUS_PATH) {
      const status = (await fake.beforeStatus?.()) ?? 200;
      sendJson(res, status, status === 200 ? fake.status : {});
      return;
    }
    if (url === TOOLS_PATH) {
      const { tools } = fake;
      sendJson(res, tools ? 200 : 404, tools ? { tools } : { error: "none" });
      return;
    }
    const body = text ? JSON.parse(text) : null;
    const seen = { method, path: url, headers, body };
    res.once("close", () => {
      if (!res.writableFinished) gone.emit("gone");
    });
    if (url.startsWith(`${TOOLS_PATH}/`)) {
      fake.toolCalls.push(seen);
      const { toolReply } = fake;
      if (toolReply !== "hang") sendJson(res, toolReply.status, toolReply.body);
      return;
    }
    if (url !== AI_CHAT_PATH) {
      fake.others.push(seen);
      if (fake.always === "hang") return;
      sendJson(res, 200, { route: url });
      return;
    }
    fake.questions.push(seen);
    const reply = fake.always ?? fake.script.shift() ?? { answer: "Fertig." };
    sendReply(res, reply, body.stream === true);
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as AddressInfo;

  const fake: FakeAiService = {
    questions: [],
    others: [],
    status: LOCAL_AI,
    tools: null,
    toolCalls: [],
    toolReply: { status: 200, body: { text: "Ergebnis", failed: false } },
    beforeStatus: null,
    script: [],
    always: null,
    token,
    folder,
    clientGone: () => once(gone, "gone"),
    close: async () => {
      delete process.env[AI_CLIENT_DIR_VARIABLE];
      delete process.env[AI_URL_VARIABLE];
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(folder, { recursive: true, force: true });
    },
  };
  process.env[AI_CLIENT_DIR_VARIABLE] = folder;
  process.env[AI_URL_VARIABLE] = `https://127.0.0.1:${port}`;
  return fake;
}
