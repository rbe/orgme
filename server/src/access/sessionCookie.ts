/** The cookie of a signed-in browser (ADR-0004 decision 12). */

import type { Request, Response } from "express";
import {
  needsRenewal,
  remainingMs,
  SESSION_LIFETIME_MS,
  signCode,
  tokenLabel,
} from "./signedCode.ts";

/**
 * A browser shares the cookies of 127.0.0.1 between all ports. The label in
 * the name keeps the sign-in of another data root, such as the demo data.
 * `__Host-` needs `Secure`, so the HTTP server of `make dev` has another name.
 */
function cookieName(req: Request, token: string): string {
  return `${req.secure ? "__Host-orgme" : "orgme-dev"}-${tokenLabel(token)}`;
}

function cookieValue(req: Request, name: string): string {
  const pairs = (req.headers.cookie ?? "").split(";").map((p) => p.trim());
  const pair = pairs.find((p) => p.startsWith(`${name}=`));
  return pair === undefined ? "" : pair.slice(name.length + 1);
}

export function startSession(req: Request, res: Response, token: string): void {
  res.cookie(cookieName(req, token), signCode(token, "session", Date.now()), {
    httpOnly: true,
    sameSite: "strict",
    secure: req.secure,
    path: "/",
    maxAge: SESSION_LIFETIME_MS,
  });
}

/** Whether the request has a valid cookie. Renews it at most once a day. */
export function continueSession(
  req: Request,
  res: Response,
  token: string,
): boolean {
  const code = cookieValue(req, cookieName(req, token));
  const remaining = remainingMs(token, "session", code, Date.now());
  if (remaining === 0) return false;
  if (needsRenewal(remaining)) startSession(req, res, token);
  return true;
}
