/**
 * How the invoice routes call rbe/erechnung and rbe/odisee26
 * (ADR-2026-12-19-pr2 decisions 4 and 7, ADR-0025 decision 4). Each failed
 * call becomes an InvoiceProblem with a German text that names the program
 * and the step.
 */

import { callerOf, type Caller } from "../subsystems/subsystemCaller.ts";
import { readSubsystemList } from "../subsystems/subsystemList.ts";

/** How long one invoice may take: odisee26 starts LibreOffice for the PDF. */
export const INVOICE_TIMEOUT_MS = 2 * 60 * 1000;

export type InvoiceProgram = "erechnung" | "odisee26";

/** A request that cannot be done, with its HTTP status and a German text for the owner. */
export class InvoiceProblem extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The caller of `program`, or InvoiceProblem 409 when it is not listed or not started. */
export function programCaller(
  dataRoot: string,
  program: InvoiceProgram,
): Caller {
  const entry = readSubsystemList(dataRoot).find((e) => e.name === program);
  if (!entry)
    throw new InvoiceProblem(409, `${program} steht nicht in subsystems.json.`);
  const caller = callerOf(dataRoot, entry, INVOICE_TIMEOUT_MS);
  if (caller === null)
    throw new InvoiceProblem(409, `${program} ist nicht gestartet.`);
  return caller;
}

/** One call of a program: the method, the path, an optional body and its type. */
export interface ProgramCall {
  program: InvoiceProgram;
  /** What OrgMe wanted, in German, such as "Rechnungsnummer holen". */
  step: string;
  method: string;
  path: string;
  body?: string | Buffer;
  contentType?: string;
}

/** Sends `call` and returns the answer when its status is 2xx. */
export async function callProgram(
  caller: Caller,
  call: ProgramCall,
): Promise<Response> {
  const headers: Record<string, string> = {
    ...(caller.init.headers as Record<string, string>),
  };
  if (call.contentType) headers["content-type"] = call.contentType;
  let answer: Response;
  try {
    answer = await fetch(`${caller.base}${call.path}`, {
      ...caller.init,
      method: call.method,
      headers,
      body: call.body,
    });
  } catch {
    throw new InvoiceProblem(
      502,
      `${call.program} hat nicht geantwortet (${call.step}).`,
    );
  }
  if (answer.status < 200 || answer.status > 299) {
    const detail = await errorText(answer);
    throw new InvoiceProblem(
      answer.status === 404 || answer.status === 409 ? answer.status : 502,
      `${call.step} bei ${call.program} ist fehlgeschlagen (Status ${answer.status}${detail ? `: ${detail}` : ""}).`,
    );
  }
  return answer;
}

/** Sends `call` with a JSON body and returns the JSON answer. */
export async function callProgramJson(
  caller: Caller,
  call: Omit<ProgramCall, "body" | "contentType"> & { json?: unknown },
): Promise<unknown> {
  const answer = await callProgram(caller, {
    ...call,
    body: call.json === undefined ? undefined : JSON.stringify(call.json),
    contentType: call.json === undefined ? undefined : "application/json",
  });
  if (answer.status === 204) return null;
  return answer.json().catch(() => {
    throw new InvoiceProblem(
      502,
      `${call.step} bei ${call.program}: die Antwort ist kein JSON.`,
    );
  });
}

/** Sends `call` and returns the body of the answer as bytes. */
export async function callProgramBytes(
  caller: Caller,
  call: ProgramCall,
): Promise<Buffer> {
  const answer = await callProgram(caller, call);
  return Buffer.from(await answer.arrayBuffer());
}

/** The `error` text of a contract error body, at most 300 characters. */
async function errorText(answer: Response): Promise<string> {
  const body: unknown = await answer.json().catch(() => null);
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === "string" ? error.slice(0, 300) : "";
}
