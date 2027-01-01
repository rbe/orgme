import type { AIMessage } from "../../../lib/ai-agent-client/index.ts";
import { AI_FAILURE_TEXT } from "./aiFailureText.ts";
import { aiFailureOf, askAi, type AiAnswer } from "./aiService.ts";

export interface CompletionRequest {
  messages: AIMessage[];
  system?: string;
  /** Aborts the request to the AI. */
  signal?: AbortSignal;
}

/**
 * A failure whose message is shown to the user verbatim by every route that
 * calls `runCompletion`, so it only ever carries copy of OrgMe.
 */
export class CompletionError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "CompletionError";
    this.status = status;
  }
}

/**
 * The German answer for a failed request to the AI, and one log line. The
 * browser gets `422` when the owner has set no AI, and `502` for each other
 * failure. A missing AI is a state and not a failure, so it is not logged.
 */
export function aiFailureAnswer(err: unknown): CompletionError {
  const failure = aiFailureOf(err);
  if (failure === "not-set-up")
    return new CompletionError(422, AI_FAILURE_TEXT[failure]);
  if (failure === "other") console.error("[ai] request failed:", err);
  else console.error(`[ai] request failed: ${failure}`);
  return new CompletionError(502, AI_FAILURE_TEXT[failure]);
}

export async function runCompletion(
  input: CompletionRequest,
): Promise<AiAnswer> {
  const { messages, system, signal } = input;
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new CompletionError(
      400,
      "Keine Nachricht übermittelt — bitte eine Frage eingeben",
    );
  }
  try {
    return await askAi(
      [
        ...(system ? [{ role: "system" as const, content: system }] : []),
        ...messages,
      ],
      signal,
    );
  } catch (err: unknown) {
    // An aborted call is the caller's timeout or the owner's stop. The caller
    // says which, and neither is a failure of the AI.
    if (signal?.aborted) throw err;
    throw aiFailureAnswer(err);
  }
}
