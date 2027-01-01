/** Reads a cookie, and sets those of the sign-in at the login service, which need HTTPS. */

import type { Request, Response } from "express";

/** `Lax`, because the browser comes back from the page of the login service. */
const ATTRIBUTES = {
  httpOnly: true,
  sameSite: "lax",
  secure: true,
  path: "/",
} as const;

const pairsOf = (req: Request) =>
  (req.headers.cookie ?? "").split(";").map((pair) => pair.trim());

export const cookieNames = (req: Request): string[] =>
  pairsOf(req).map((pair) => pair.split("=")[0] ?? "");

export function cookieValue(req: Request, name: string): string {
  const pair = pairsOf(req).find((p) => p.startsWith(`${name}=`));
  return pair === undefined ? "" : pair.slice(name.length + 1);
}

export function setCookie(
  res: Response,
  name: string,
  value: string,
  maxAge: number,
): void {
  res.cookie(name, value, { ...ATTRIBUTES, maxAge });
}

export function clearCookie(res: Response, name: string): void {
  res.clearCookie(name, ATTRIBUTES);
}
