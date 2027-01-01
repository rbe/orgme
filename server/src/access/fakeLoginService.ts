/**
 * Test helper: the login service of rbe/orgme-login as the OrgMe server sees it
 * (rule 20 of rbe/orgme-contract). It sets the environment variables that name
 * the service, and `close` removes them.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import {
  LOGIN_CLIENT_DIR_VARIABLE,
  LOGIN_CLIENT_FILES,
  LOGIN_URL_VARIABLE,
} from "@rbe/orgme-contract";
import { listenHttps } from "../subsystems/httpsTestServer.ts";

const SECRET = "5".repeat(64);

export interface FakeLoginService {
  /** The one code that it takes, and the token that it gives for it. */
  code: string;
  token: string;
  active: boolean;
  /** The forms of `/token`, and the number of questions about a token. */
  exchanges: Record<string, string>[];
  questions: number;
  stop(): Promise<void>;
  close(): Promise<void>;
}

export async function startFakeLoginService(): Promise<FakeLoginService> {
  const app = express();
  const { server, origin, cert } = await listenHttps(app);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-login-client-"));
  fs.writeFileSync(path.join(folder, LOGIN_CLIENT_FILES.secret), `${SECRET}\n`);
  fs.writeFileSync(path.join(folder, LOGIN_CLIENT_FILES.cert), cert);
  process.env[LOGIN_CLIENT_DIR_VARIABLE] = folder;
  process.env[LOGIN_URL_VARIABLE] = origin;

  const stop = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  const service: FakeLoginService = {
    code: "the-code",
    token: "the-token",
    active: true,
    exchanges: [],
    questions: 0,
    stop,
    close: async () => {
      if (server.listening) await stop();
      delete process.env[LOGIN_CLIENT_DIR_VARIABLE];
      delete process.env[LOGIN_URL_VARIABLE];
      fs.rmSync(folder, { recursive: true, force: true });
    },
  };

  const basic = Buffer.from(`orgme:${SECRET}`).toString("base64");
  app.get("/health", (_req, res) => res.json({ name: "login" }));
  app.use(express.urlencoded({ extended: false }), (req, res, next) => {
    if (req.headers.authorization === `Basic ${basic}`) return next();
    res.status(401).json({ error: "invalid_client" });
  });
  app.post("/token", (req, res) => {
    const form = req.body as Record<string, string>;
    service.exchanges.push(form);
    if (form.code !== service.code)
      return res.status(400).json({ error: "invalid_grant" });
    res.json({ access_token: service.token, token_type: "Bearer" });
  });
  app.post("/introspection", (req, res) => {
    service.questions++;
    const { token } = req.body as Record<string, string>;
    res.json({ active: service.active && token === service.token });
  });
  return service;
}
