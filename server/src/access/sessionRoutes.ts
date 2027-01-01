/**
 * `/api/session`: how a browser signs in (ADR-0004 decision 12). These are the
 * only two routes of `/api` that answer without a sign-in.
 */

import express, { Router } from "express";
import type { Request, Response } from "express";
import type { SessionState } from "../../../shared/src/access/accessTypes.ts";
import { readAccessToken } from "./accessTokens.ts";
import { continueSession, startSession } from "./sessionCookie.ts";
import { remainingMs } from "./signedCode.ts";

export const LINK_REFUSED_ERROR =
  "Der Anmelde-Link ist abgelaufen oder ungültig. „make sign-in“ zeigt einen neuen.";

export function createSessionRouter(dataRoot: string): Router {
  const router = Router();

  router.get("/", (req: Request, res: Response<SessionState>) => {
    const token = readAccessToken(dataRoot, "token");
    res.setHeader("Cache-Control", "no-store");
    res.json({ signedIn: token !== null && continueSession(req, res, token) });
  });

  router.post(
    "/",
    express.json({ limit: "1kb" }),
    (req: Request, res: Response<SessionState | { error: string }>) => {
      const code: unknown = (req.body as { code?: unknown } | undefined)?.code;
      if (typeof code !== "string") {
        res.status(400).json({ error: "Der Anmelde-Code fehlt" });
        return;
      }
      const token = readAccessToken(dataRoot, "token");
      if (token === null || !remainingMs(token, "link", code, Date.now())) {
        res.status(401).json({ error: LINK_REFUSED_ERROR });
        return;
      }
      startSession(req, res, token);
      res.status(201).json({ signedIn: true });
    },
  );

  return router;
}
