/**
 * Who may call OrgMe (ADR-0004 decision 12). `localRequestGuard` runs first and
 * keeps foreign web pages out. These guards keep out the other programs of the
 * machine and the other containers of the pod.
 */

import type { NextFunction, Request, RequestHandler, Response } from "express";
import {
  type AccessTokenName,
  readAccessToken,
  sameSecret,
} from "./accessTokens.ts";
import { continueSession } from "./sessionCookie.ts";

export const NOT_SIGNED_IN_ERROR =
  "Nicht angemeldet. Öffne den Anmelde-Link von „make sign-in“.";

export const MCP_TOKEN_ERROR =
  "Unauthorized. Send the header Authorization: Bearer with the content of orgme/mcp-token in the OrgMe data root.";

function hasBearer(req: Request, token: string): boolean {
  const [, given] =
    /^Bearer +(\S+)$/i.exec(req.headers.authorization ?? "") ?? [];
  return given !== undefined && sameSecret(given, token);
}

function refuse(res: Response, body: object): void {
  res.setHeader("WWW-Authenticate", "Bearer");
  res.status(401).json(body);
}

/** Reads the token at each request, so a deleted file signs out at once. */
function guard(
  dataRoot: string,
  name: AccessTokenName,
  mayPass: (req: Request, res: Response, token: string) => boolean,
  refusal: object,
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const token = readAccessToken(dataRoot, name);
    if (token === null || !mayPass(req, res, token)) {
      return refuse(res, refusal);
    }
    next();
  };
}

/** `/api`: the browser with its cookie, or a script with `orgme/token`. */
export function requireSignIn(dataRoot: string): RequestHandler {
  return guard(
    dataRoot,
    "token",
    (req, res, token) =>
      hasBearer(req, token) || continueSession(req, res, token),
    { error: NOT_SIGNED_IN_ERROR },
  );
}

/** `/mcp`: only `orgme/mcp-token`. The error is a JSON-RPC body (ADR-0024). */
export function requireMcpToken(dataRoot: string): RequestHandler {
  const mayPass = (req: Request, _res: Response, token: string) =>
    hasBearer(req, token);
  return guard(dataRoot, "mcp-token", mayPass, {
    jsonrpc: "2.0",
    error: { code: -32001, message: MCP_TOKEN_ERROR },
    id: null,
  });
}
