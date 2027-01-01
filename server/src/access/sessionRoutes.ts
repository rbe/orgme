/**
 * `/api/session`: how a browser signs in (ADR-0004 decision 12). These are the
 * only two routes of `/api` that answer without a sign-in.
 */

import express, { Router } from "express";
import type { Request, Response } from "express";
import type { SessionState } from "../../../shared/src/access/accessTypes.ts";
import { LOGIN_SERVICE } from "@rbe/orgme-contract";
import { hasLogin } from "./accessGuards.ts";
import { readAccessToken } from "./accessTokens.ts";
import { LoginServiceError, type LoginService } from "./loginService.ts";
import { continueSession, startSession } from "./sessionCookie.ts";
import { remainingMs } from "./signedCode.ts";

export const LINK_REFUSED_ERROR =
  "Der Anmelde-Link ist abgelaufen oder ungültig. „make sign-in“ zeigt einen neuen.";

export const LINK_OF_SERVICE_ERROR =
  "OrgMe hat keinen eigenen Anmelde-Link. Öffne den Link des Anmeldedienstes.";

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

/** With a login service there is no link of OrgMe, so there is no `POST`. */
export function createLoginSessionRouter(service: LoginService): Router {
  const router = Router();
  const { address } = LOGIN_SERVICE;

  async function stateOf(req: Request): Promise<SessionState> {
    try {
      const signedIn = await hasLogin(req, service);
      const answers = signedIn || (await service.answers());
      return { signedIn, login: { address, answers } };
    } catch (err) {
      if (!(err instanceof LoginServiceError)) throw err;
      console.error(`[access] ${err.message}`);
      return { signedIn: false, login: { address, answers: false } };
    }
  }

  router.get("/", (req: Request, res: Response<SessionState>, next) => {
    res.setHeader("Cache-Control", "no-store");
    stateOf(req).then((state) => res.json(state), next);
  });

  router.all("/", (_req: Request, res: Response) => {
    res.status(404).json({ error: LINK_OF_SERVICE_ERROR });
  });

  return router;
}
