/**
 * `/login` and `/login/callback`: how a browser signs in at the login service
 * (rule 20 of rbe/orgme-contract, ADR-0004 decision 13).
 */

import { createHash, randomBytes } from "node:crypto";
import { Router } from "express";
import type { Request, RequestHandler, Response } from "express";
import { LOGIN_PATHS, LOGIN_SERVICE } from "@rbe/orgme-contract";
import { sameSecret } from "./accessTokens.ts";
import { clearCookie, cookieNames, cookieValue, setCookie } from "./cookies.ts";
import {
  CLIENT_NAME,
  LoginServiceError,
  type LoginService,
} from "./loginService.ts";

export const LOGIN_COOKIE = "__Host-orgme-login-token";

/** Each sign-in has a cookie of its own, because two tabs can sign in at the same time. */
const STEP_COOKIE = "__Host-orgme-login-step-";

const stepCookie = (state: string) =>
  `${STEP_COOKIE}${createHash("sha256").update(state).digest("hex").slice(0, 8)}`;

/** A foreign page can open `/login` again and again, and a browser with too many cookies is refused. */
const MAX_OPEN_STEPS = 5;
const MAX_PAGE_LENGTH = 1000;

const STEP_LIFETIME_MS = 60 * 60 * 1000;
const TOKEN_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

/** What the browser keeps between the two routes. */
interface Step {
  state: string;
  verifier: string;
  /** The page of OrgMe that the owner opened. */
  page: string;
}

const TEXTS = {
  silent: [
    "Der Anmeldedienst antwortet nicht. „make run“ im Ordner von OrgMe startet ihn.",
    "The login service does not answer. “make run” in the folder of OrgMe starts it.",
  ],
  refused: [
    "Die Anmeldung ist nicht gelungen.",
    "The sign-in did not succeed.",
  ],
} as const;

function sendFailure(
  res: Response,
  status: number,
  [de, en]: (typeof TEXTS)[keyof typeof TEXTS],
): void {
  res
    .status(status)
    .type("html")
    .send(
      `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>OrgMe</title><p>${de}</p><p lang="en">${en}</p><p><a href="${LOGIN_PATHS.start}">Erneut anmelden / <span lang="en">Sign in again</span></a></p></html>`,
    );
}

/**
 * A page of OrgMe itself. `URL` reads `//host` and `/\host` as a browser does,
 * and it makes `//host` of `/.//host`, so the result is checked too.
 */
function ownPage(to: unknown): string {
  const base = "https://127.0.0.1";
  if (typeof to !== "string" || !to.startsWith("/") || !URL.canParse(to, base))
    return "/";
  const { origin, pathname, search } = new URL(to, base);
  const page = pathname + search;
  const isOther =
    origin !== base ||
    page.startsWith("//") ||
    page.startsWith(LOGIN_PATHS.start) ||
    page.length > MAX_PAGE_LENGTH;
  return isOther ? "/" : page;
}

const portOf = (req: Request) =>
  new URL(`https://${req.headers.host ?? ""}`).port;

const ownAddress = (req: Request) => `https://127.0.0.1:${portOf(req)}`;

const callbackOf = (req: Request) => ownAddress(req) + LOGIN_PATHS.callback;

function authorizationAddress(req: Request, { state, verifier }: Step): string {
  const query = new URLSearchParams({
    client_id: CLIENT_NAME,
    response_type: "code",
    scope: "openid",
    redirect_uri: callbackOf(req),
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  return `${LOGIN_SERVICE.address}/auth?${query.toString()}`;
}

function readStep(req: Request, given: string): Step | null {
  try {
    const text = Buffer.from(cookieValue(req, stepCookie(given)), "base64url");
    const { state, verifier, page } = JSON.parse(text.toString()) as Step;
    const isStep = typeof state === "string" && typeof verifier === "string";
    if (!isStep || !sameSecret(given, state)) return null;
    return { state, verifier, page: ownPage(page) };
  } catch {
    return null; // No cookie, or not one of this route: the caller starts again.
  }
}

/** Forgets the oldest sign-ins that this browser did not finish. It sends the oldest cookie first. */
function forgetOldSteps(req: Request, res: Response): void {
  const open = cookieNames(req).filter((name) => name.startsWith(STEP_COOKIE));
  const old = open.slice(0, Math.max(0, open.length - MAX_OPEN_STEPS + 1));
  for (const name of old) clearCookie(res, name);
}

/** Express 4 does not see a handler that fails later. */
const handled =
  (route: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  (req, res, next) => {
    route(req, res).catch(next);
  };

export function createLoginRouter(service: LoginService): Router {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  router.get(
    "/",
    handled(async (req, res) => {
      const page = ownPage(req.query.to);
      if (req.hostname !== "127.0.0.1") {
        const query = new URLSearchParams({ to: page }).toString();
        return res.redirect(
          303,
          `${ownAddress(req)}${LOGIN_PATHS.start}?${query}`,
        );
      }
      if (!(await service.answers()))
        return sendFailure(res, 503, TEXTS.silent);
      const [state, verifier] = [0, 1].map(() =>
        randomBytes(32).toString("base64url"),
      ) as [string, string];
      const step: Step = { state, verifier, page };
      const value = Buffer.from(JSON.stringify(step)).toString("base64url");
      forgetOldSteps(req, res);
      setCookie(res, stepCookie(state), value, STEP_LIFETIME_MS);
      res.redirect(303, authorizationAddress(req, step));
    }),
  );

  router.get(
    "/callback",
    handled(async (req, res) => {
      const { code, state } = req.query;
      const isAnswer = typeof code === "string" && typeof state === "string";
      const step = isAnswer ? readStep(req, state) : null;
      if (!isAnswer || step === null)
        return sendFailure(res, 400, TEXTS.refused);
      clearCookie(res, stepCookie(state));
      try {
        const token = await service.tokenOfCode({
          code,
          verifier: step.verifier,
          callback: callbackOf(req),
        });
        if (token === null) return sendFailure(res, 400, TEXTS.refused);
        setCookie(res, LOGIN_COOKIE, token, TOKEN_LIFETIME_MS);
        res.redirect(303, step.page);
      } catch (err) {
        if (!(err instanceof LoginServiceError)) throw err;
        console.error(`[access] ${err.message}`);
        sendFailure(res, 503, TEXTS.silent);
      }
    }),
  );

  return router;
}
