/**
 * Codes that OrgMe signs with its token, so that the server stores no session
 * (ADR-0004 decision 12). A code is `<expiry in ms>.<HMAC-SHA256>`. The purpose
 * is part of the signature, so the code of a link is no session.
 */

import { createHmac } from "node:crypto";
import { sameSecret } from "./accessTokens.ts";

export type CodePurpose = "link" | "session";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export const LINK_LIFETIME_MS = 10 * MINUTE_MS;
export const SESSION_LIFETIME_MS = 90 * DAY_MS;
/** A session is renewed when it is older than one day. */
const RENEW_BELOW_MS = SESSION_LIFETIME_MS - DAY_MS;

const LIFETIME_MS: Record<CodePurpose, number> = {
  link: LINK_LIFETIME_MS,
  session: SESSION_LIFETIME_MS,
};

const CODE_RE = /^(\d{13})\.([0-9a-f]{64})$/;

function signature(token: string, purpose: string, expiry: string): string {
  return createHmac("sha256", token)
    .update(`orgme:${purpose}:${expiry}`)
    .digest("hex");
}

export function signCode(
  token: string,
  purpose: CodePurpose,
  now: number,
): string {
  const expiry = String(now + LIFETIME_MS[purpose]);
  return `${expiry}.${signature(token, purpose, expiry)}`;
}

/** How long the code is still valid, in ms, or 0 for a code that opens nothing. */
export function remainingMs(
  token: string,
  purpose: CodePurpose,
  code: string,
  now: number,
): number {
  const [, expiry, given] = CODE_RE.exec(code) ?? [];
  if (expiry === undefined || given === undefined) return 0;
  if (!sameSecret(given, signature(token, purpose, expiry))) return 0;
  return Math.max(0, Number(expiry) - now);
}

export function needsRenewal(remaining: number): boolean {
  return remaining < RENEW_BELOW_MS;
}

/** A short public name for the token, which says nothing about it. */
export function tokenLabel(token: string): string {
  return signature(token, "name", "").slice(0, 8);
}
