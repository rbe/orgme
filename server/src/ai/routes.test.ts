// id: ADR-0007
// id: ADR-0004
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import express from "express";
import type { AddressInfo } from "net";
import type { Server } from "http";
import type { ApiErrorBody } from "../../../shared/src/kernel/types.ts";

/**
 * `POST /api/ai/complete` failure copy (ORGME-ERROR-LEAK).
 *
 * The AI panels render this route's `{ error }`. A provider or network failure
 * message can carry the configured base URL, a model path, or a fragment of
 * the API key — the same material `settings/routes.ts` withholds from its own
 * GET. `CompletionError` is ours and curated, so it still passes through;
 * anything else is logged and answered generically.
 */
/**
 * `makeError` is handed the *same* module instance the router will import.
 * `vi.resetModules()` gives the route a fresh `CompletionError` class, so an
 * error built from a separately-imported copy would fail the `instanceof`
 * check and silently take the generic branch — making the pass-through test
 * look like it worked when it had not.
 */
async function startAiServer(
  makeError: (real: typeof import("./complete.ts")) => unknown,
) {
  vi.resetModules();
  vi.doMock("./complete.ts", async () => {
    const real =
      await vi.importActual<typeof import("./complete.ts")>("./complete.ts");
    return {
      ...real,
      runCompletion: () => {
        throw makeError(real);
      },
    };
  });
  const { aiRouter } = await import("./routes.ts");

  const app = express();
  app.use(express.json());
  app.use("/api/ai", aiRouter);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe("POST /api/ai/complete — upstream failures are not echoed", () => {
  let server: Server | undefined;
  let errorSpy: MockInstance<typeof console.error>;

  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(async () => {
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    server = undefined;
    errorSpy.mockRestore();
    vi.doUnmock("./complete.ts");
    vi.restoreAllMocks();
  });

  const complete = (baseUrl: string) =>
    fetch(`${baseUrl}/api/ai/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
    });

  it("answers 502 without the provider's message, URL or key fragment", async () => {
    const started = await startAiServer(
      () =>
        new Error(
          "connect ECONNREFUSED http://192.168.1.50:11434 (Authorization: Bearer sk-live-abc123)",
        ),
    );
    server = started.server;

    const res = await complete(started.baseUrl);

    expect(res.status).toBe(502);
    const { error } = (await res.json()) as ApiErrorBody;
    expect(error).toBe(
      "Anfrage an die KI fehlgeschlagen — bitte KI-Einstellungen und Server-Log prüfen",
    );
    for (const leaked of [
      "sk-live-abc123",
      "192.168.1.50",
      "Bearer",
      "ECONNREFUSED",
      "11434",
    ]) {
      expect(error).not.toContain(leaked);
    }
    // The detail must still reach the operator somewhere.
    expect(errorSpy).toHaveBeenCalled();
  });

  it("still passes a curated CompletionError through unchanged", async () => {
    const started = await startAiServer(
      (real) =>
        new real.CompletionError(
          400,
          "Keine Nachricht übermittelt — bitte eine Frage eingeben",
        ),
    );
    server = started.server;

    const res = await complete(started.baseUrl);

    expect(res.status).toBe(400);
    const { error } = (await res.json()) as ApiErrorBody;
    expect(error).toBe(
      "Keine Nachricht übermittelt — bitte eine Frage eingeben",
    );
  });
});

describe("POST /api/ai/complete — the owner stops the answer", () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    server = undefined;
    vi.doUnmock("./complete.ts");
    vi.restoreAllMocks();
  });

  it("aborts the provider request when the browser closes, and logs nothing", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    let provider: AbortSignal | undefined;
    vi.resetModules();
    vi.doMock("./complete.ts", async () => {
      const real =
        await vi.importActual<typeof import("./complete.ts")>("./complete.ts");
      return {
        ...real,
        // A provider that answers only when it is stopped.
        runCompletion: ({ signal }: { signal: AbortSignal }) => {
          provider = signal;
          return new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () =>
              reject(new real.CompletionError(502, "gestoppt")),
            );
          });
        },
      };
    });
    const { aiRouter } = await import("./routes.ts");
    const app = express();
    app.use(express.json());
    app.use("/api/ai", aiRouter);
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const { port } = server.address() as AddressInfo;

    const owner = new AbortController();
    const request = fetch(`http://127.0.0.1:${port}/api/ai/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
      signal: owner.signal,
    });
    await vi.waitFor(() => expect(provider).toBeDefined());
    expect(provider?.aborted).toBe(false);
    owner.abort();

    await expect(request).rejects.toThrow();
    await vi.waitFor(() => expect(provider?.aborted).toBe(true));
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
