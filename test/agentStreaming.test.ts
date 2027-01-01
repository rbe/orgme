// id: ADR-0007
import { afterEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "net";
import type { Server } from "http";
import { streamAgentToSSE } from "../lib/ai-agent-client/streaming.ts";

/**
 * A browser that closes the agent chat must stop the run
 * (ORGME-AGENT-DISCONNECT): before the fix the server kept pulling events —
 * and paying for tokens — until the model finished.
 */
let server: Server | undefined;

afterEach(async () => {
  if (server) await new Promise<void>((r) => server!.close(() => r()));
  server = undefined;
});

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("streamAgentToSSE on disconnect (ORGME-AGENT-DISCONNECT)", () => {
  it("stops consuming the stream once the client has gone", async () => {
    let pulled = 0;
    let finished!: () => void;
    const done = new Promise<void>((r) => (finished = r));

    async function* events() {
      try {
        for (let i = 0; i < 50; i++) {
          pulled++;
          yield {
            event: "on_chat_model_stream",
            data: { chunk: { content: `t${i} ` } },
          };
          await tick(20);
        }
      } finally {
        finished();
      }
    }

    const app = express();
    app.post("/agent", (_req, res) => {
      void streamAgentToSSE(events(), res, () => "Fehler");
    });
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const { port } = server.address() as AddressInfo;

    const client = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/agent`, {
      method: "POST",
      signal: client.signal,
    });
    const reader = res.body!.getReader();
    await reader.read(); // the first token arrived
    client.abort();

    // The generator is closed soon after the disconnect, far short of all 50.
    await Promise.race([done, tick(2_000)]);
    expect(pulled).toBeLessThan(10);
  });
});

describe("streamAgentToSSE abort signal (ORGME-AGENT-DISCONNECT)", () => {
  it("aborts the run's controller when the client disconnects, not on a normal end", async () => {
    const app = express();
    const controllers: AbortController[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));

    async function* slow() {
      yield {
        event: "on_chat_model_stream",
        data: { chunk: { content: "a" } },
      };
      await gate; // a model call that would run on after the disconnect
    }
    async function* quick() {
      yield {
        event: "on_chat_model_stream",
        data: { chunk: { content: "b" } },
      };
    }

    app.post("/:kind", (req, res) => {
      const abort = new AbortController();
      abort.signal.addEventListener("abort", release);
      controllers.push(abort);
      void streamAgentToSSE(
        req.params.kind === "slow" ? slow() : quick(),
        res,
        () => "Fehler",
        abort,
      );
    });
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const { port } = server.address() as AddressInfo;

    expect(
      await (
        await fetch(`http://127.0.0.1:${port}/quick`, { method: "POST" })
      ).text(),
    ).toContain('"type":"done"');
    expect(controllers[0].signal.aborted).toBe(false);

    const client = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/slow`, {
      method: "POST",
      signal: client.signal,
    });
    await res.body!.getReader().read();
    client.abort();
    await Promise.race([gate, tick(2_000)]);
    expect(controllers[1].signal.aborted).toBe(true);
  });
});
