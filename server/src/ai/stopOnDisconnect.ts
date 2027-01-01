import type { Response } from "express";

/**
 * Aborts when the browser closes the request before its answer is complete:
 * the owner stopped it or left the page (ADR-0007 decision 11). A route calls
 * this first, because a disconnect before the call is not seen.
 */
export function stopOnDisconnect(res: Response): AbortController {
  const stop = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) stop.abort();
  });
  return stop;
}
