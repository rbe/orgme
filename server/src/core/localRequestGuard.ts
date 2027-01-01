/**
 * Local-request guard (ORGME-DNS-REBIND, ADR-0004 decision 9).
 *
 * The dev server binds to `127.0.0.1`. The container image
 * binds `0.0.0.0` so a port published on `127.0.0.1` can reach it (ADR-0018);
 * that publish address is still loopback. Either way, any web page open in
 * the owner's browser can reach the loopback address:
 *
 * - **DNS rebinding.** A page re-points its own host name at `127.0.0.1`. Page
 *   and API then share an origin, so the browser lets the page read every
 *   response and send any request — including `POST /api/settings`, which
 *   stores an MCP server *command*, and `POST /api/ai/agent`, which starts it.
 *   The request still names the attacker's host in `Host`.
 * - **Cross-site "simple" requests.** A form post (or `fetch` with
 *   `mode: "no-cors"`) needs no preflight; `POST /api/entries/:id/restore`
 *   takes no body and changes an entry. The request carries the page's `Origin`.
 *
 * So every request must name a loopback host in `Host`, and a state-changing
 * request that carries an `Origin` must come from the page that `Host` names,
 * with the same port. Another program on this machine can serve a page on
 * another port, and the browser sends the cookie of OrgMe from there too. The
 * Vite dev server proxies `/api` with the browser's own `Host: localhost:8175`.
 * A request without `Origin` (curl, scripts) is not a browser page and passes
 * the origin check.
 *
 * This is not the sign-in, which `server/src/access/` checks next (ADR-0004
 * decision 12), and it does not open the remote-access gate
 * (ADR-0028 § Mobile direction); it keeps the loopback-only model of
 * ADR-0004 true inside the browser.
 */

import type { NextFunction, Request, Response } from "express";

/** Host names that always mean this machine. */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Methods that must not change state (RFC 9110 § 9.2.1). */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const FOREIGN_HOST_ERROR =
  "Zugriff verweigert — OrgMe beantwortet nur Anfragen an localhost oder 127.0.0.1";

export const FOREIGN_ORIGIN_ERROR =
  "Anfrage einer fremden Webseite abgelehnt — Änderungen sind nur aus OrgMe selbst möglich";

/**
 * The parsed value, or `null` when it does not parse. Goes through
 * `URL` so `LOCALHOST:8175`, `[::1]:8765` and userinfo tricks
 * (`localhost@evil.example` names `evil.example`) are read the way a browser
 * reads them.
 */
function parsedUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isLoopbackHost(host: string | undefined): boolean {
  const url = host ? parsedUrl(`http://${host}`) : null;
  return url !== null && LOOPBACK_HOSTS.has(url.hostname);
}

/** Whether `origin` is the page that `host` names. The scheme gives a missing port. */
function isOwnOrigin(origin: string, host: string): boolean {
  const from = parsedUrl(origin);
  return (
    from !== null && from.host === parsedUrl(`${from.protocol}//${host}`)?.host
  );
}

function reject(req: Request, res: Response, what: string, error: string) {
  // JSON.stringify: both values come from the request and must not be able to
  // forge extra log lines.
  console.warn(
    `[security] 403 ${req.method} ${req.path}: ${what} ${JSON.stringify(
      what === "Host" ? req.headers.host : req.headers.origin,
    )}`,
  );
  res.status(403).json({ error });
}

export function localRequestGuard(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const { host = "", origin } = req.headers;
  if (!isLoopbackHost(host)) {
    return reject(req, res, "Host", FOREIGN_HOST_ERROR);
  }
  if (
    origin !== undefined &&
    !SAFE_METHODS.has(req.method) &&
    !isOwnOrigin(origin, host)
  ) {
    return reject(req, res, "Origin", FOREIGN_ORIGIN_ERROR);
  }
  next();
}
