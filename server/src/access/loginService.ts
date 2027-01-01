/**
 * The OrgMe server as a client of the login service (rbe/orgme-login, rule 20
 * of rbe/orgme-contract). `ORGME_LOGIN_CLIENT_DIR` names a folder with the
 * secret of OrgMe and the certificate of the service. Both are read at each
 * request. The secret and a token go into no log line and no answer.
 */

import path from "node:path";
import {
  LOGIN_ANSWER_SECONDS,
  LOGIN_CLIENT_DIR_VARIABLE,
  LOGIN_CLIENT_FILES,
  LOGIN_SERVICE,
  LOGIN_URL_VARIABLE,
} from "@rbe/orgme-contract";
import { dispatcherOfCertificate } from "../subsystems/subsystemCertificate.ts";
import { readTokenFile } from "../subsystems/subsystemToken.ts";

const TIMEOUT_MS = 5_000;

/** The name of OrgMe at the login service. */
export const CLIENT_NAME = "orgme";

/** Anybody on this machine can send a cookie, so the list of answers has an end. */
const MAX_KEPT_ANSWERS = 200;

/** The service gives no answer, or not the one that it promises. */
export class LoginServiceError extends Error {
  constructor(detail: string, cause?: unknown) {
    super(`login service: ${detail}`, { cause });
    this.name = "LoginServiceError";
  }
}

export interface LoginService {
  /** Whether somebody can sign in now. */
  answers(): Promise<boolean>;
  /** The access token for a code, or null when the service refuses the code. */
  tokenOfCode(code: CodeOfBrowser): Promise<string | null>;
  isActive(token: string): Promise<boolean>;
}

export interface CodeOfBrowser {
  code: string;
  verifier: string;
  callback: string;
}

/** How OrgMe is started: with a login service, or with its own sign-in link. */
export function loginClientFolder(): string | null {
  return process.env[LOGIN_CLIENT_DIR_VARIABLE] || null;
}

function serverAddress(): string {
  const address =
    process.env[LOGIN_URL_VARIABLE] || LOGIN_SERVICE.serverAddress;
  if (!URL.canParse(address) || new URL(address).protocol !== "https:")
    throw new Error(`${LOGIN_URL_VARIABLE} is not an https address`);
  return address.replace(/\/+$/, "");
}

interface Access {
  secret: string;
  dispatcher: object;
}

function readAccess(folder: string): Access {
  const fileOf = (name: string) =>
    [path.join(folder, name), `${LOGIN_CLIENT_DIR_VARIABLE}/${name}`] as const;
  const secret = readTokenFile(...fileOf(LOGIN_CLIENT_FILES.secret));
  const dispatcher = dispatcherOfCertificate(
    ...fileOf(LOGIN_CLIENT_FILES.cert),
  );
  if (secret === null || dispatcher === null)
    throw new LoginServiceError("it has not written its files yet");
  return { secret, dispatcher };
}

async function ask(
  folder: string,
  route: string,
  form?: Record<string, string>,
): Promise<Response> {
  const { secret, dispatcher } = readAccess(folder);
  const basic = Buffer.from(`${CLIENT_NAME}:${secret}`).toString("base64");
  const init = {
    method: form ? "POST" : "GET",
    headers: form ? { Authorization: `Basic ${basic}` } : {},
    body: form ? new URLSearchParams(form) : undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    dispatcher,
  };
  try {
    return await fetch(serverAddress() + route, init as RequestInit);
  } catch (err) {
    const code = (err as { cause?: { code?: unknown } }).cause?.code;
    throw new LoginServiceError(`no answer (${String(code ?? "time")})`, err);
  }
}

async function fieldsOf(answer: Response): Promise<Record<string, unknown>> {
  const body: unknown = await answer.json().catch(() => null);
  if (typeof body !== "object" || body === null)
    throw new LoginServiceError(`status ${answer.status} without JSON`);
  return body as Record<string, unknown>;
}

async function askIsActive(folder: string, token: string): Promise<boolean> {
  const answer = await ask(folder, "/introspection", { token });
  if (!answer.ok) throw new LoginServiceError(`status ${answer.status}`);
  return (await fieldsOf(answer)).active === true;
}

interface KeptAnswer {
  active: Promise<boolean>;
  until: number;
}

export function loginService(folder: string): LoginService {
  const kept = new Map<string, KeptAnswer>();

  /** Requests at the same time share one question. A failure is no answer to keep. */
  function askOnce(token: string): Promise<boolean> {
    const active = askIsActive(folder, token);
    kept.set(token, {
      active,
      until: Date.now() + LOGIN_ANSWER_SECONDS * 1000,
    });
    active.catch(() => kept.delete(token));
    const [oldest] = kept.keys();
    if (kept.size > MAX_KEPT_ANSWERS && oldest !== undefined)
      kept.delete(oldest);
    return active;
  }

  return {
    answers: async () => {
      try {
        const { ok, status } = await ask(folder, "/health");
        if (!ok) throw new LoginServiceError(`status ${status}`);
        return true;
      } catch (err) {
        if (!(err instanceof LoginServiceError)) throw err;
        console.error(`[access] ${err.message}`);
        return false;
      }
    },
    tokenOfCode: async ({ code, verifier, callback }) => {
      const answer = await ask(folder, "/token", {
        grant_type: "authorization_code",
        code,
        code_verifier: verifier,
        redirect_uri: callback,
      });
      if (answer.status === 400) return null;
      const { access_token: token } = await fieldsOf(answer);
      if (!answer.ok || typeof token !== "string")
        throw new LoginServiceError(`status ${answer.status}`);
      return token;
    },
    isActive: (token) => {
      const known = kept.get(token);
      if (known && known.until > Date.now()) return known.active;
      kept.delete(token);
      return askOnce(token);
    },
  };
}
