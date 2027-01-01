/**
 * Global Express error handler (see ADR-0004 decision 10).
 *
 * Everything under `/api/*` answers JSON `{ error }`. Two rules:
 *
 * 1. **Honour the status the error carries.** Express and `body-parser` attach
 *    `status` / `statusCode` — 413 for a body over the parser limit, 400 for
 *    malformed JSON. Hard-coding 500 turned both into "unexpected server
 *    error", which is neither true nor actionable for the client.
 * 2. **Never echo a 5xx message.** Internal messages can quote paths or body
 *    fragments, so 5xx answers a generic German string and the detail goes to
 *    the server log instead. The one exception is an error that sets
 *    `expose: true` on purpose because its message is curated copy —
 *    `UnreadableDataFileError` (`core/dataFile.ts`) names the damaged file so
 *    the owner can repair it; its parse error, which quotes the file, stays
 *    in the log.
 */

import type { Request, Response, NextFunction } from "express";

/** Shape Express / `body-parser` errors actually have at runtime. */
interface HttpError extends Error {
  status?: number;
  statusCode?: number;
  /** `body-parser` failure discriminator, e.g. `"entity.too.large"`. */
  type?: string;
  /**
   * `http-errors` convention: the message is safe to send. `http-errors`
   * sets it only below 500; on a 5xx it is a deliberate opt-in (rule 2).
   */
  expose?: boolean;
}

/**
 * German copy for the `body-parser` failures a client can trigger. Their raw
 * `message` quotes the offending body (`Unexpected token 'n', "not json" …`),
 * which must not be reflected back to the caller.
 */
const BODY_PARSER_COPY: Record<string, string> = {
  "entity.too.large": "Anfrage zu groß",
  "entity.parse.failed": "Ungültiger JSON-Body",
  "encoding.unsupported": "Nicht unterstützte Zeichenkodierung",
  "entity.verify.failed": "Ungültiger Anfrage-Body",
  "request.aborted": "Anfrage abgebrochen",
  "parameters.too.many": "Zu viele Parameter",
};

const GENERIC_4XX = "Ungültige Anfrage";
const GENERIC_5XX = "Interner Serverfehler";

/**
 * What a client may read of a server error (rule 2): its message when the
 * error opted in with `expose: true`, generic copy otherwise.
 */
function publicServerErrorMessage(err: unknown): string {
  const e = err as HttpError | null;
  return e?.expose === true && e.message ? e.message : GENERIC_5XX;
}

/** The error's own HTTP status, or 500 when it carries nothing usable. */
function httpStatus(err: HttpError): number {
  const raw = err.status ?? err.statusCode;
  if (
    typeof raw === "number" &&
    Number.isInteger(raw) &&
    raw >= 400 &&
    raw <= 599
  ) {
    return raw;
  }
  return 500;
}

export function apiErrorHandler(
  err: HttpError,
  req: Request,
  res: Response,
  next: NextFunction,
) {
  // Streaming already started (e.g. an AI response) — only Express can
  // recover, by destroying the socket.
  if (res.headersSent) return void next(err);

  const status = httpStatus(err);

  if (status >= 500) {
    console.error(`[api] ${status} ${req.method} ${req.path}:`, err);
    return void res
      .status(status)
      .json({ error: publicServerErrorMessage(err) });
  }

  const message =
    BODY_PARSER_COPY[err.type ?? ""] ?? err.message ?? GENERIC_4XX;
  res.status(status).json({ error: message || GENERIC_4XX });
}
