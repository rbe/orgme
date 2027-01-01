// A browser refuses a larger body with keepalive. One character can need three bytes.
const MAX_KEEPALIVE_CHARS = 20_000;

const MAX_STORE_MS = 20_000;

/**
 * What the request of a form that stores each change needs besides its body:
 * it goes on when the page goes, and one that hangs counts as failed, so that
 * the owner can close the form.
 */
export function storeRequest(
  body: string,
): Pick<RequestInit, "keepalive" | "signal"> {
  return {
    keepalive: body.length <= MAX_KEEPALIVE_CHARS,
    signal: AbortSignal.timeout(MAX_STORE_MS),
  };
}

/** Whether no answer came, or none in time. The server can have stored the change. */
export const isUnanswered = (error: unknown) =>
  error instanceof TypeError || (error as Error)?.name === "TimeoutError";
