/**
 * `/api/ai/service/settings*`: the settings page of the AI service in
 * Einstellungen (ADR-0007 decision 9). The browser asks OrgMe, and OrgMe asks
 * the service with its token. No other route of the service is reachable from
 * the browser. The router comes before `express.json()`, because the body goes
 * on unchanged.
 */

import express, { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import { forwardRequest } from "../subsystems/subsystemForward.ts";
import { aiServiceAccess } from "./aiService.ts";
import { AI_FAILURE_TEXT } from "./aiFailureText.ts";
import { stopOnDisconnect } from "./stopOnDisconnect.ts";

/** A local model can need more than a minute to load for the test question. */
const SETTINGS_TIMEOUT_MS = 180_000;

export const SETTINGS_TOO_SLOW =
  "Der KI-Dienst hat nicht in 3 Minuten geantwortet — bei einem großen lokalen Modell bitte noch einmal versuchen";

/** The service refuses a longer body, so OrgMe does not read one. */
const SETTINGS_BODY_LIMIT = "64kb";

export const SETTINGS_TOO_LARGE = "Die Eingabe ist zu groß";

async function forwardSettings(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const stop = stopOnDisconnect(res);
  try {
    const access = aiServiceAccess();
    const notStarted = AI_FAILURE_TEXT["not-started"];
    if (access === null) {
      res.status(502).json({ error: notStarted });
      return;
    }
    await forwardRequest(
      {
        url: new URL(`${access.baseUrl}${req.path}`),
        token: access.token,
        dispatcher: access.dispatcher,
        notStarted,
        tooSlow: SETTINGS_TOO_SLOW,
        timeoutMs: SETTINGS_TIMEOUT_MS,
        stop: stop.signal,
        body: Buffer.isBuffer(req.body) ? req.body : undefined,
      },
      req,
      res,
    );
  } catch (err) {
    next(err);
  }
}

export const aiServiceRouter = Router({ strict: true, caseSensitive: true });
const readBody = express.raw({ type: () => true, limit: SETTINGS_BODY_LIMIT });
aiServiceRouter.get("/settings", forwardSettings);
aiServiceRouter.put("/settings", readBody, forwardSettings);
aiServiceRouter.post("/settings/models", readBody, forwardSettings);
aiServiceRouter.post("/settings/test", readBody, forwardSettings);
aiServiceRouter.get("/settings/tools", forwardSettings);
aiServiceRouter.put("/settings/tools", readBody, forwardSettings);
aiServiceRouter.post("/settings/tools/load", readBody, forwardSettings);
aiServiceRouter.use((_req, res) => {
  res.status(404).json({ error: "Diese Adresse gibt es nicht" });
});
aiServiceRouter.use(
  (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if ((err as { status?: unknown } | null)?.status !== 413) return next(err);
    res.status(413).json({ error: SETTINGS_TOO_LARGE });
  },
);
