/**
 * The OrgMe server as a client of the AI service (rbe/orgme-ai, rule 18 of
 * rbe/orgme-contract, ADR-0007 decision 2). The service holds the provider,
 * the model, and the keys. OrgMe has a folder with a token and the certificate
 * of the service, which `ORGME_AI_CLIENT_DIR` names. Both files are read at
 * each request, because the service writes them when it starts. The token goes
 * into no log line and no answer.
 */

import path from "node:path";
import {
  AI_CHAT_PATH,
  AI_CLIENT_CERT_FILE,
  AI_CLIENT_DIR_VARIABLE,
  AI_ERROR_STATUS,
  AI_SERVICE,
  AI_STATUS_PATH,
  AI_URL_VARIABLE,
  OWNER_ACTION_HEADER,
  TOKEN_FILE_NAME,
  type AiErrorCode,
  type AiStatus,
} from "@rbe/orgme-contract";
import type { AIConnection } from "../../../lib/ai-agent-client/index.ts";
import type { AiState } from "../../../shared/src/ai/aiTypes.ts";
import { dispatcherOfCertificate } from "../subsystems/subsystemCertificate.ts";
import {
  authorizationHeader,
  readTokenFile,
} from "../subsystems/subsystemToken.ts";

const STATUS_TIMEOUT_MS = 5_000;

/**
 * Says that the owner started the request. Every question of OrgMe is one:
 * „Senden“ in the chat, the AI button of a page, and the save of a capture
 * with the switch „Eingaben mit KI einordnen“ on (ADR-0025 decision 12). A
 * timer or a start of OrgMe must never use this header.
 */
const BY_THE_OWNER = { [OWNER_ACTION_HEADER]: "true" };

/** What a failed request points at. `other` is a failure that no rule names. */
export type AiFailure = AiErrorCode | "not-started" | "other";

export class AiServiceError extends Error {
  readonly failure: AiFailure;

  constructor(failure: AiFailure, detail: string, cause?: unknown) {
    super(`AI service: ${failure} (${detail})`, { cause });
    this.name = "AiServiceError";
    this.failure = failure;
  }
}

function isErrorCode(value: unknown): value is AiErrorCode {
  return typeof value === "string" && Object.hasOwn(AI_ERROR_STATUS, value);
}

/**
 * The failure in an error of a request. LangChain and the OpenAI client wrap
 * an `AiServiceError` as `cause`. An error in the middle of a stream has the
 * code of the service in `code`.
 */
export function aiFailureOf(err: unknown, depth = 0): AiFailure {
  if (err instanceof AiServiceError) return err.failure;
  if (typeof err !== "object" || err === null || depth > 4) return "other";
  const { code, cause } = err as { code?: unknown; cause?: unknown };
  return isErrorCode(code) ? code : aiFailureOf(cause, depth + 1);
}

/** The address, the token, and the trusted certificate of the running service. */
export interface AiServiceAccess {
  baseUrl: string;
  token: string;
  dispatcher: object;
}

function serviceAddress(): string {
  const address =
    process.env[AI_URL_VARIABLE] || `https://127.0.0.1:${AI_SERVICE.port}`;
  if (!URL.canParse(address) || new URL(address).protocol !== "https:")
    throw new Error(`${AI_URL_VARIABLE} is not an https address`);
  return address.replace(/\/+$/, "");
}

/** How OrgMe reaches the AI service, or `null` when it has not started. */
export function aiServiceAccess(): AiServiceAccess | null {
  const folder = process.env[AI_CLIENT_DIR_VARIABLE];
  if (!folder) return null;
  const token = readTokenFile(
    path.join(folder, TOKEN_FILE_NAME),
    `${AI_CLIENT_DIR_VARIABLE}/${TOKEN_FILE_NAME}`,
  );
  const dispatcher = dispatcherOfCertificate(
    path.join(folder, AI_CLIENT_CERT_FILE),
    `${AI_CLIENT_DIR_VARIABLE}/${AI_CLIENT_CERT_FILE}`,
    // A slow local model can be silent for long. The owner ends it with „Stopp“.
    { headersTimeout: 0, bodyTimeout: 0 },
  );
  if (token === null || dispatcher === null) return null;
  return { baseUrl: serviceAddress(), token, dispatcher };
}

function requireAccess(): AiServiceAccess {
  const access = aiServiceAccess();
  if (access === null) throw new AiServiceError("not-started", "no files");
  return access;
}

async function failureOfAnswer(answer: Response): Promise<AiServiceError> {
  const body: unknown = await answer.json().catch(() => null);
  const code = (body as { code?: unknown } | null)?.code;
  return new AiServiceError(
    isErrorCode(code) ? code : "other",
    `status ${answer.status}`,
  );
}

/** The codes of a connection that nobody accepts, because the service does not run. */
const NOT_STARTED_CODES = ["ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"];

/** A connection that fails in any other way, such as at its certificate, is no missing service. */
function failureOfConnection(err: unknown): AiServiceError {
  const code = (err as { cause?: { code?: unknown } }).cause?.code;
  const notStarted = NOT_STARTED_CODES.some((known) => known === code);
  return new AiServiceError(
    notStarted ? "not-started" : "other",
    `no answer, ${String(code ?? "no code")}`,
    err,
  );
}

/** A `fetch` for the service that throws an `AiServiceError` for each failure but an abort. */
function serviceFetch(access: AiServiceAccess): typeof globalThis.fetch {
  return async (url, init) => {
    let answer: Response;
    try {
      answer = await fetch(url, {
        ...init,
        redirect: "manual",
        dispatcher: access.dispatcher,
      } as RequestInit);
    } catch (err) {
      if (init?.signal?.aborted) throw err;
      throw failureOfConnection(err);
    }
    if (!answer.ok) throw await failureOfAnswer(answer);
    return answer;
  };
}

function askService(route: string, init: RequestInit): Promise<Response> {
  const access = requireAccess();
  return serviceFetch(access)(`${access.baseUrl}${route}`, {
    ...init,
    headers: { ...init.headers, ...authorizationHeader(access.token) },
  });
}

/** The failure that the log has already. The browser asks for the state every 30 seconds. */
let loggedStatusFailure: string | null = null;

function logStatusFailure(err: unknown): void {
  const failure = String(err);
  if (failure === loggedStatusFailure) return;
  loggedStatusFailure = failure;
  console.error("[ai] status failed:", err);
}

/** Which AI OrgMe has. A failure is a state, and only a new failure writes a log line. */
export async function aiState(): Promise<AiState> {
  try {
    const answer = await askService(AI_STATUS_PATH, {
      signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
    });
    const { ready, ...ai } = (await answer.json()) as AiStatus;
    loggedStatusFailure = null;
    return { state: ready ? "ready" : "not-set-up", ...ai };
  } catch (err) {
    const notStarted = aiFailureOf(err) === "not-started";
    if (!notStarted) logStatusFailure(err);
    return {
      state: notStarted ? "not-started" : "failed",
      provider: null,
      model: null,
      host: null,
      external: false,
    };
  }
}

/** The service as the chat model of the agent. */
export function agentConnection(thinking: boolean): AIConnection {
  const access = requireAccess();
  return {
    baseUrl: `${access.baseUrl}${AI_CHAT_PATH.replace(/\/chat\/completions$/, "")}`,
    token: access.token,
    headers: BY_THE_OWNER,
    fetch: serviceFetch(access),
    thinking,
  };
}

export interface AiQuestionMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AiAnswer {
  content: string;
  model: string;
}

/** One question of the owner and its whole answer. */
export async function askAi(
  messages: AiQuestionMessage[],
  signal?: AbortSignal,
): Promise<AiAnswer> {
  const answer = await askService(AI_CHAT_PATH, {
    method: "POST",
    headers: { "content-type": "application/json", ...BY_THE_OWNER },
    body: JSON.stringify({ messages }),
    signal,
  });
  const { model, choices } = (await answer.json()) as {
    model: string;
    choices: { message: { content: string | null } }[];
  };
  return { model, content: choices[0]?.message.content ?? "" };
}
