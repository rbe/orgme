// id: ADR-0025
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Server as HttpsServer } from "node:https";
import { listenHttps, writeSubsystemCertificate } from "./httpsTestServer.ts";
import { createSubsystemsRouter } from "./routes.ts";
import {
  forwardToSubsystem,
  MAX_UNSIZED_BODY,
  targetUrl,
} from "./subsystemForward.ts";
import { apiErrorHandler } from "../core/errorHandler.ts";

/**
 * The shell side of ADR-0025: the list of subsystems, their state from
 * `GET /health`, and the forwarding route with the token of decision 5.
 */

const TOKEN = "a".repeat(64);

interface Seen {
  authorization?: string;
  cookie?: string;
  origin?: string;
  body?: string;
  url?: string;
  contentLength?: string;
  transferEncoding?: string;
}

function listen(
  app: express.Express,
): Promise<{ server: Server; origin: string }> {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, origin: `http://127.0.0.1:${port}` });
    });
  });
}

/** A subsystem of the contract that asks for TOKEN on every route. */
function fakeDashboard(seen: Seen): express.Express {
  const app = express();
  app.use((req, res, next) => {
    seen.authorization = req.headers.authorization;
    seen.cookie = req.headers.cookie;
    seen.origin = req.headers.origin;
    seen.url = req.url;
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      res
        .status(401)
        .set("WWW-Authenticate", "Bearer")
        .json({ error: "Token fehlt" });
      return;
    }
    next();
  });
  app.get("/health", (_req, res) => {
    res.json({
      name: "dashboard",
      version: "1.2.3",
      contract: 4,
      tools: true,
    });
  });
  app.get("/api/dashboard", (_req, res) => {
    res.set("ETag", '"v7"').type("text/markdown").send("# Board\n");
  });
  app.get("/api/media", (req, res) => {
    if (req.headers.range !== "bytes=2-4") {
      res.set("Accept-Ranges", "bytes").type("audio/mpeg").send("0123456789");
      return;
    }
    res
      .status(206)
      .set({ "Accept-Ranges": "bytes", "Content-Range": "bytes 2-4/10" })
      .type("audio/mpeg")
      .send("234");
  });
  app.get("/api/broken", (_req, res) => {
    res.type("text/plain").write("part of a body");
    setTimeout(() => res.socket?.destroy(), 20);
  });
  app.put("/api/dashboard", express.text({ type: "*/*" }), (req, res) => {
    seen.body = req.body as string;
    seen.contentLength = req.headers["content-length"];
    seen.transferEncoding = req.headers["transfer-encoding"];
    res.status(204).end();
  });
  return app;
}

describe("the OrgMe shell and its subsystems", () => {
  let dataRoot: string;
  let orgMe: Server;
  let orgMeUrl: string;
  const others: (Server | HttpsServer)[] = [];

  const writeList = (list: unknown) =>
    fs.writeFileSync(
      path.join(dataRoot, "subsystems.json"),
      JSON.stringify(list),
    );
  const writeToken = (token: string) => {
    fs.mkdirSync(path.join(dataRoot, "dashboard"), { recursive: true });
    fs.writeFileSync(path.join(dataRoot, "dashboard", "token"), `${token}\n`, {
      mode: 0o600,
    });
  };
  const startDashboard = async (seen: Seen) => {
    return startHttps(fakeDashboard(seen));
  };
  /** Starts `app` with HTTPS and puts its certificate in the file that OrgMe trusts. */
  const startHttps = async (app: express.Express) => {
    const { server, origin, cert } = await listenHttps(app);
    others.push(server);
    writeSubsystemCertificate(dataRoot, "dashboard", cert);
    return origin;
  };
  /** An address where nothing listens: a server that was started and closed again. */
  const deadOrigin = async () => {
    const { server, origin, cert } = await listenHttps(express());
    await new Promise((r) => server.close(r));
    writeSubsystemCertificate(dataRoot, "dashboard", cert);
    return origin;
  };
  const getList = async () => {
    const answer = await fetch(`${orgMeUrl}/api/subsystems`);
    return { status: answer.status, text: await answer.text() };
  };

  beforeEach(async () => {
    dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-subsystems-"));
    const app = express();
    app.use("/api/subsystems", createSubsystemsRouter(dataRoot));
    app.use(apiErrorHandler);
    ({ server: orgMe, origin: orgMeUrl } = await listen(app));
  });

  afterEach(() => {
    orgMe.close();
    for (const s of others.splice(0)) s.close();
    fs.rmSync(dataRoot, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  /** A 500 makes apiErrorHandler log the error. The test expects that line and keeps it off stderr. */
  function expectServerErrorLog() {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    return () =>
      expect(logged).toHaveBeenCalledWith(
        "[api] 500 GET /api/subsystems:",
        expect.anything(),
      );
  }

  it("starts with an empty list when subsystems.json does not exist", async () => {
    const { status, text } = await getList();
    expect(status).toBe(200);
    expect(JSON.parse(text)).toEqual({ subsystems: [] });
  });

  it("shows a listed subsystem that does not answer as not started, with how to start it", async () => {
    writeList({ subsystems: [{ name: "dashboard", url: await deadOrigin() }] });
    const { text } = await getList();
    expect(JSON.parse(text)).toEqual({
      subsystems: [
        {
          name: "dashboard",
          state: "not-started",
          version: null,
          detail: null,
          startHint: "Im Repository rbe/dashboard mit „make run“ starten.",
          exports: false,
          imports: false,
          tools: false,
        },
      ],
    });
  });

  it("shows a subsystem as started when GET /health answers with the token of its token file", async () => {
    const seen: Seen = {};
    writeList({
      subsystems: [{ name: "dashboard", url: await startDashboard(seen) }],
    });
    writeToken(TOKEN);
    const { text } = await getList();
    const [entry] = JSON.parse(text).subsystems;
    expect(entry).toMatchObject({
      name: "dashboard",
      state: "started",
      version: "1.2.3",
      tools: true,
    });
    expect(seen.authorization).toBe(`Bearer ${TOKEN}`);
    expect(text).not.toContain(TOKEN);
  });

  it("asks GET /health and forwards below the path of a url, as odisee26 needs for /odisee", async () => {
    const seen: Seen = {};
    const outer = express();
    outer.use("/odisee", fakeDashboard(seen));
    const origin = await startHttps(outer);
    writeList({ subsystems: [{ name: "dashboard", url: `${origin}/odisee` }] });
    writeToken(TOKEN);

    const [entry] = JSON.parse((await getList()).text).subsystems;
    const forwarded = await fetch(
      `${orgMeUrl}/api/subsystems/dashboard/api/dashboard?x=1`,
    );

    expect(entry).toMatchObject({ state: "started", version: "1.2.3" });
    expect(forwarded.status).toBe(200);
    expect(await forwarded.text()).toBe("# Board\n");
    expect(seen.url).toBe("/api/dashboard?x=1");
  });

  it("names the token file when the subsystem refuses the token", async () => {
    writeList({
      subsystems: [{ name: "dashboard", url: await startDashboard({}) }],
    });
    writeToken("b".repeat(64));
    const [entry] = JSON.parse((await getList()).text).subsystems;
    expect(entry.state).toBe("error");
    expect(entry.detail).toContain("dashboard/token");
  });

  it("refuses a list with an address that is not on this machine, and names the file", async () => {
    writeList({
      subsystems: [{ name: "dashboard", url: "https://example.org:4173" }],
    });
    const expectLogged = expectServerErrorLog();
    const { status, text } = await getList();
    expect(status).toBe(500);
    expect(JSON.parse(text).error).toContain("subsystems.json");
    expectLogged();
  });

  it("refuses a list with a name that the contract does not know", async () => {
    writeList({ subsystems: [{ name: "unknown" }] });
    const expectLogged = expectServerErrorLog();
    expect((await getList()).status).toBe(500);
    expectLogged();
  });

  it("forwards a GET with its query and sends the token, not the cookie of the browser", async () => {
    const seen: Seen = {};
    writeList({
      subsystems: [{ name: "dashboard", url: await startDashboard(seen) }],
    });
    writeToken(TOKEN);
    const answer = await fetch(
      `${orgMeUrl}/api/subsystems/dashboard/api/dashboard?x=1`,
      {
        headers: { cookie: "session=1", authorization: "Bearer from-the-page" },
      },
    );
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toContain("text/markdown");
    expect(answer.headers.get("etag")).toBe('"v7"');
    expect(await answer.text()).toBe("# Board\n");
    expect(seen.url).toBe("/api/dashboard?x=1");
    expect(seen.authorization).toBe(`Bearer ${TOKEN}`);
    expect(seen.cookie).toBeUndefined();
  });

  it("forwards a PUT body with every byte and passes the status of the subsystem", async () => {
    const seen: Seen = {};
    writeList({
      subsystems: [{ name: "dashboard", url: await startDashboard(seen) }],
    });
    writeToken(TOKEN);
    const body = "# Board\n\n- [Link](https://example.org) ü\n";
    const answer = await fetch(
      `${orgMeUrl}/api/subsystems/dashboard/api/dashboard`,
      {
        method: "PUT",
        headers: { "content-type": "text/markdown" },
        body,
      },
    );
    expect(answer.status).toBe(204);
    expect(seen.body).toBe(body);
  });

  // corpus serve of rbe/emailtodisk answers 411 to a chunked body, so the
  // route sends each body with its length.
  it("forwards a body with a Content-Length and not chunked", async () => {
    const seen: Seen = {};
    writeList({
      subsystems: [{ name: "dashboard", url: await startDashboard(seen) }],
    });
    writeToken(TOKEN);
    const body = '{"window":"2024-01"} ü';
    const answer = await fetch(
      `${orgMeUrl}/api/subsystems/dashboard/api/dashboard`,
      { method: "PUT", headers: { "content-type": "application/json" }, body },
    );
    expect(answer.status).toBe(204);
    expect(seen.transferEncoding).toBeUndefined();
    expect(seen.contentLength).toBe(String(Buffer.byteLength(body)));
    expect(seen.body).toBe(body);
  });

  // The unit page of rbe/emailtodisk plays audio and video from /api/file.
  it("forwards a range request and the part of the file", async () => {
    const seen: Seen = {};
    writeList({
      subsystems: [{ name: "dashboard", url: await startDashboard(seen) }],
    });
    writeToken(TOKEN);
    const answer = await fetch(
      `${orgMeUrl}/api/subsystems/dashboard/api/media`,
      { headers: { range: "bytes=2-4" } },
    );
    expect(answer.status).toBe(206);
    expect(answer.headers.get("content-range")).toBe("bytes 2-4/10");
    expect(answer.headers.get("accept-ranges")).toBe("bytes");
    expect(await answer.text()).toBe("234");
  });

  it("lists the other subsystems when the certificate of one cannot be read", async () => {
    writeList({
      subsystems: [
        { name: "dashboard", url: await startDashboard({}) },
        { name: "ernaehrung" },
      ],
    });
    writeToken(TOKEN);
    // A folder where the certificate file should be cannot be read as a file.
    fs.mkdirSync(path.join(dataRoot, "ernaehrung", "tls", "cert.pem"), {
      recursive: true,
    });
    const { status, text } = await getList();
    expect(status).toBe(200);
    const list = JSON.parse(text) as {
      subsystems: { name: string; state: string; detail: string | null }[];
    };
    expect(list.subsystems.map((s) => [s.name, s.state])).toEqual([
      ["dashboard", "started"],
      ["ernaehrung", "error"],
    ]);
    expect(list.subsystems[1].detail).toBe(
      "Cannot read the certificate file ernaehrung/tls/cert.pem",
    );
  });

  it("answers 404 with the error body for a subsystem that is not listed", async () => {
    const answer = await fetch(`${orgMeUrl}/api/subsystems/dashboard/health`);
    expect(answer.status).toBe(404);
    expect(((await answer.json()) as { error: string }).error).toContain(
      "subsystems.json",
    );
  });

  it("answers 502 with the error body when the listed subsystem does not answer", async () => {
    writeList({ subsystems: [{ name: "dashboard", url: await deadOrigin() }] });
    const answer = await fetch(`${orgMeUrl}/api/subsystems/dashboard/health`);
    expect(answer.status).toBe(502);
    expect(await answer.json()).toEqual({
      error: "Das Subsystem dashboard ist nicht gestartet",
    });
  });

  it("answers 502 when the certificate file of the subsystem does not exist, and does not call it", async () => {
    const seen: Seen = {};
    const origin = await startDashboard(seen);
    fs.rmSync(path.join(dataRoot, "dashboard", "tls"), { recursive: true });
    writeList({ subsystems: [{ name: "dashboard", url: origin }] });
    writeToken(TOKEN);
    const answer = await fetch(`${orgMeUrl}/api/subsystems/dashboard/health`);
    expect(answer.status).toBe(502);
    expect(seen.url).toBeUndefined();
  });

  it("keeps running when a subsystem breaks off in the middle of a body", async () => {
    writeList({
      subsystems: [{ name: "dashboard", url: await startDashboard({}) }],
    });
    writeToken(TOKEN);
    await fetch(`${orgMeUrl}/api/subsystems/dashboard/api/broken`)
      .then((a) => a.text())
      .catch(() => "broken off");
    const answer = await fetch(`${orgMeUrl}/api/subsystems`);
    expect(answer.status).toBe(200);
  });

  it("reports an error when GET /health does not follow the contract", async () => {
    const app = express();
    app.get("/health", (_req, res) => {
      res.json({ name: "dashboard", version: "0.9.0", contract: 1 });
    });
    const origin = await startHttps(app);
    writeList({ subsystems: [{ name: "dashboard", url: origin }] });
    const [entry] = JSON.parse((await getList()).text).subsystems;
    expect(entry).toMatchObject({ state: "error", version: "0.9.0" });
    expect(entry.detail).toContain("Vertrag 1");
  });

  it("keeps the policy headers of an answer, and gives a document without a policy one that runs nothing", async () => {
    const app = express();
    app.get("/mail", (_req, res) => {
      res
        .set({
          "Content-Security-Policy": "default-src 'none'; sandbox",
          "X-Frame-Options": "SAMEORIGIN",
        })
        .type("html")
        .send("<script>1</script>");
    });
    app.get("/drawing", (_req, res) => {
      res.type("image/svg+xml").send("<svg/>");
    });
    app.get("/data", (_req, res) => {
      res.json({});
    });
    writeList({
      subsystems: [{ name: "dashboard", url: await startHttps(app) }],
    });
    const headersOf = async (route: string) =>
      (await fetch(`${orgMeUrl}/api/subsystems/dashboard${route}`)).headers;

    const mail = await headersOf("/mail");
    expect(mail.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(mail.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(mail.get("x-content-type-options")).toBe("nosniff");
    const drawing = await headersOf("/drawing");
    expect(drawing.get("content-security-policy")).toMatch(
      /default-src 'none'.*sandbox/,
    );
    const data = await headersOf("/data");
    expect(data.get("content-security-policy")).toBeNull();
    expect(data.get("x-content-type-options")).toBe("nosniff");
  });

  it("limits the wait for the head of an answer, not the time of its body", async () => {
    const app = express();
    app.get("/slow-body", (_req, res) => {
      res.type("text/plain").write("first ");
      setTimeout(() => res.end("last"), 500);
    });
    app.get("/slow-head", (_req, res) => {
      setTimeout(() => res.end("late"), 500);
    });
    const entry = { name: "dashboard" as const, origin: await startHttps(app) };
    const proxy = express();
    proxy.use((req, res) => {
      void forwardToSubsystem(dataRoot, entry, req.url, req, res, 200);
    });
    const { server, origin } = await listen(proxy);
    others.push(server);

    const body = await fetch(`${origin}/slow-body`);
    expect(await body.text()).toBe("first last");
    expect((await fetch(`${origin}/slow-head`)).status).toBe(502);
  });

  it("refuses a body without a length that is over the limit", async () => {
    const seen: Seen = {};
    writeList({
      subsystems: [{ name: "dashboard", url: await startDashboard(seen) }],
    });
    writeToken(TOKEN);
    const answer = await fetch(
      `${orgMeUrl}/api/subsystems/dashboard/api/dashboard`,
      {
        method: "PUT",
        body: new Blob([Buffer.alloc(MAX_UNSIZED_BODY + 1)]).stream(),
        duplex: "half",
      } as RequestInit,
    );
    expect(answer.status).toBe(413);
    expect(seen.url).toBeUndefined();
  });

  it("keeps each forwarded path on the origin of the subsystem", () => {
    const origin = "https://127.0.0.1:4173";
    expect(targetUrl({ origin }, "//example.org/x")?.href).toBe(
      "https://127.0.0.1:4173/example.org/x",
    );
    expect(targetUrl({ origin }, "/../../etc")?.origin).toBe(origin);
  });

  it("keeps each forwarded path below the path of the address", () => {
    const entry = { origin: "https://127.0.0.1:8080", path: "/odisee" };
    expect(targetUrl(entry, "/health?x=1")?.href).toBe(
      "https://127.0.0.1:8080/odisee/health?x=1",
    );
    expect(targetUrl(entry, "/../other")).toBeNull();
    expect(targetUrl(entry, "/%2e%2e/other")).toBeNull();
  });
});
