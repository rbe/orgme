/**
 * OrgMe hands records from one subsystem to another (rbe/orgme-contract
 * ADR-0001 rules 15 and 16, ADR-0025 decision 14). Only a button of the
 * owner starts it: `POST /api/subsystems/send`. Nothing sends by a timer or
 * at start.
 *
 * For each record OrgMe asks `GET /export?path=` of the source, announces the
 * record with `POST /import` at the target, copies each file from its `href`
 * to `PUT /import/{id}/files/{name}` as a stream, and ends with
 * `POST /import/{id}/done`. A file never sits in the memory of OrgMe. The
 * origin of the record and the transcripts it names go on unchanged; the
 * target checks them.
 */

import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import {
  EXPORT_PATH,
  type ExportFile,
  type ExportRecord,
  IMPORT_PATH,
  type ImportDone,
  type ImportRequest,
  MAX_EXPORT_FILES,
  type RecordOrigin,
  isPlainFileName,
} from "@rbe/orgme-contract";
import { type Dispatcher, request } from "undici";
import type {
  SubsystemSendResult,
  SubsystemSentRecord,
} from "../../../shared/src/subsystems/subsystemTypes.ts";
import type { ListedSubsystem } from "./subsystemList.ts";
import { announces, type Caller, callerOf } from "./subsystemCaller.ts";
import { isRelativeHref } from "./subsystemSearch.ts";

/** How long one send may take: a video of some GB needs minutes. */
export const SEND_TIMEOUT_MS = 30 * 60 * 1000;
/** The most records of one send. */
export const MAX_SEND_PATHS = 50;

/** A send that cannot start, with its HTTP status and a German text for the owner. */
export class SendRefused extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** One record that did not arrive, with a German text for the owner. */
class RecordProblem extends Error {}

/** The two callers of a send, or SendRefused. */
export async function sendPair(
  dataRoot: string,
  list: ListedSubsystem[],
  from: string,
  to: string,
): Promise<{ source: Caller; target: Caller }> {
  const source = startedCaller(dataRoot, list, from);
  const target = startedCaller(dataRoot, list, to);
  if (!(await offers(source, "export", from)))
    throw new SendRefused(409, `Das Subsystem ${from} gibt keine Daten ab.`);
  if (!(await offers(target, "import", to)))
    throw new SendRefused(409, `Das Subsystem ${to} nimmt keine Daten an.`);
  return { source, target };
}

/** What `name` announces, or SendRefused when it stopped and left its certificate file. */
async function offers(
  caller: Caller,
  flag: "export" | "import",
  name: string,
): Promise<boolean> {
  try {
    return await announces(caller, flag);
  } catch (e) {
    console.error(`[subsystems] ${name} does not answer:`, e);
    throw new SendRefused(409, `Das Subsystem ${name} ist nicht gestartet.`);
  }
}

function startedCaller(
  dataRoot: string,
  list: ListedSubsystem[],
  name: string,
): Caller {
  const entry = list.find((e) => e.name === name);
  if (!entry)
    throw new SendRefused(
      404,
      `Das Subsystem ${name} steht nicht in subsystems.json`,
    );
  const caller = callerOf(dataRoot, entry, SEND_TIMEOUT_MS);
  if (caller === null)
    throw new SendRefused(409, `Das Subsystem ${name} ist nicht gestartet.`);
  return caller;
}

/** Sends each record of `paths` from `from` to `to`, one after the other. */
export async function sendRecords(
  dataRoot: string,
  list: ListedSubsystem[],
  from: string,
  to: string,
  paths: string[],
): Promise<SubsystemSendResult> {
  const { source, target } = await sendPair(dataRoot, list, from, to);
  const result: SubsystemSendResult = { sent: [], problems: [] };
  for (const path of paths) {
    try {
      result.sent.push(await sendRecord(source, target, from, path));
    } catch (e) {
      result.problems.push({ path, detail: problemText(e) });
    }
  }
  return result;
}

/** fetch and undici throw many classes when a connection breaks; each ends only its own record. */
function problemText(e: unknown): string {
  if (e instanceof RecordProblem) return e.message;
  // The code only: the message can hold the path of the record.
  const code = (e as { code?: unknown } | null)?.code;
  console.error("[subsystems] send broke off:", code ?? (e as Error)?.name);
  return "Die Übertragung ist abgebrochen, oder ein Subsystem hat nicht geantwortet.";
}

async function sendRecord(
  source: Caller,
  target: Caller,
  from: string,
  path: string,
): Promise<SubsystemSentRecord> {
  const record = await exportedRecord(source, path);
  const id = await startImport(target, from, record);
  for (const file of record.files) await copyFile(source, target, id, file);
  const done = await finishImport(target, id);
  return { path, title: done.title, href: done.href };
}

function isExportFile(v: unknown): v is ExportFile {
  if (typeof v !== "object" || v === null) return false;
  const file = v as Record<string, unknown>;
  return (
    typeof file.name === "string" &&
    isPlainFileName(file.name) &&
    typeof file.href === "string" &&
    file.href.startsWith("/") &&
    !file.href.startsWith("//") &&
    Number.isSafeInteger(file.size) &&
    (file.size as number) >= 0 &&
    isOptionalText(file.transcriptOf)
  );
}

function isOptionalText(v: unknown): v is string | undefined {
  return v === undefined || typeof v === "string";
}

function isRecordOrigin(v: unknown): v is RecordOrigin {
  if (typeof v !== "object" || v === null) return false;
  const { url, author, published } = v as Record<string, unknown>;
  return [url, author, published].every(isOptionalText);
}

/** The body of `GET /export` when it has the shape of rule 15, otherwise `null`. */
export function exportRecordOf(body: unknown): ExportRecord | null {
  if (typeof body !== "object" || body === null) return null;
  const { title, origin, files } = body as Record<string, unknown>;
  if (typeof title !== "string" || !Array.isArray(files)) return null;
  if (files.length === 0 || files.length > MAX_EXPORT_FILES) return null;
  if (!files.every(isExportFile)) return null;
  if (origin === undefined) return { title, files };
  return isRecordOrigin(origin) ? { title, origin, files } : null;
}

async function exportedRecord(
  source: Caller,
  path: string,
): Promise<ExportRecord> {
  const url = `${source.base}${EXPORT_PATH}?path=${encodeURIComponent(path)}`;
  const answer = await fetch(url, source.init);
  if (answer.status !== 200)
    throw new RecordProblem(await statusText("GET /export", answer));
  const record = exportRecordOf(await answer.json().catch(() => null));
  if (record === null)
    throw new RecordProblem(
      "GET /export antwortet nicht im Format des Vertrags.",
    );
  return record;
}

/** "<route> antwortet mit Status <n>", and the error text of the subsystem when it sends one. */
async function statusText(route: string, answer: Response): Promise<string> {
  const body: unknown = await answer.json().catch(() => null);
  const error =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>).error
      : undefined;
  const text = `${route} antwortet mit Status ${answer.status}.`;
  return typeof error === "string" && error ? `${text} ${error}` : text;
}

function postInit(caller: Caller, body?: unknown): RequestInit {
  return {
    ...caller.init,
    method: "POST",
    headers: {
      ...(caller.init.headers as Record<string, string>),
      "content-type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

/** The body of `POST /import`: the record without the addresses of its files. */
function importRequestOf(source: string, record: ExportRecord): ImportRequest {
  const { title, origin } = record;
  const files = record.files.map(({ name, size, transcriptOf }) => ({
    name,
    size,
    transcriptOf,
  }));
  return { source, title, origin, files };
}

async function startImport(
  target: Caller,
  from: string,
  record: ExportRecord,
): Promise<string> {
  const answer = await fetch(
    `${target.base}${IMPORT_PATH}`,
    postInit(target, importRequestOf(from, record)),
  );
  if (answer.status !== 201)
    throw new RecordProblem(await statusText("POST /import", answer));
  const body: unknown = await answer.json().catch(() => null);
  const id = (body as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id))
    throw new RecordProblem(
      "POST /import antwortet nicht im Format des Vertrags.",
    );
  return id;
}

/** Copies the bytes of one file from the source to the target as a stream. */
async function copyFile(
  source: Caller,
  target: Caller,
  id: string,
  file: ExportFile,
): Promise<void> {
  const download = await fetch(`${source.base}${file.href}`, source.init);
  if (download.status !== 200 || download.body === null)
    throw new RecordProblem(await statusText(`GET ${file.href}`, download));
  const name = encodeURIComponent(file.name);
  const upload = await request(
    `${target.base}${IMPORT_PATH}/${id}/files/${name}`,
    {
      method: "PUT",
      headers: {
        ...(target.init.headers as Record<string, string>),
        "content-type": "application/octet-stream",
        "content-length": String(file.size),
      },
      body: Readable.fromWeb(download.body as NodeReadableStream),
      dispatcher: (target.init as unknown as { dispatcher: Dispatcher })
        .dispatcher,
      signal: target.init.signal ?? undefined,
    },
  );
  if (upload.statusCode !== 204) {
    const text = await upload.body.text().catch(() => "");
    throw new RecordProblem(
      `PUT ${IMPORT_PATH}/…/files/${file.name} antwortet mit Status ${upload.statusCode}. ${errorOf(text)}`.trim(),
    );
  }
  await upload.body.dump();
}

function errorOf(text: string): string {
  try {
    const error = (JSON.parse(text) as { error?: unknown }).error;
    return typeof error === "string" ? error : "";
  } catch {
    return "";
  }
}

async function finishImport(target: Caller, id: string): Promise<ImportDone> {
  const answer = await fetch(
    `${target.base}${IMPORT_PATH}/${id}/done`,
    postInit(target),
  );
  if (answer.status !== 200)
    throw new RecordProblem(await statusText("POST /import/…/done", answer));
  const body: unknown = await answer.json().catch(() => null);
  const { title, href } = (body ?? {}) as Record<string, unknown>;
  if (
    typeof title !== "string" ||
    typeof href !== "string" ||
    !isRelativeHref(href)
  )
    throw new RecordProblem(
      "POST /import/…/done antwortet nicht im Format des Vertrags.",
    );
  return { title, href };
}
