/**
 * AI type detection for the capture bar (ADR-0007 decision 10).
 *
 * The capture bar sends a new entry without a type marker (`event:`, `todo:`,
 * `[ ]`, `!Frist`). If the owner turned on „Eingaben mit KI einordnen“, the
 * server asks the AI what the text is: a note, a task with
 * an optional Frist, an event with a day and an optional time, or a request
 * for the assistant, which the capture bar hands over and does not save. The answer
 * is checked field by field; anything else is no answer. With no answer —
 * switch off, no AI set up, timeout, failure of the AI, unreadable reply — the caller keeps the fixed rules (`detectType`).
 */

import type { EntryType } from "../../../shared/src/kernel/types.ts";
import { isDateKey, localDateKey } from "../../../shared/src/kernel/dateKey.ts";
import { repeatRuleOfMarker } from "../../../shared/src/journal/repeatRule.ts";
import type { AppSettings } from "../settings/settings.ts";
import { runCompletion } from "./complete.ts";

/** How long a save waits for the AI before the fixed rules decide. */
export const CAPTURE_CLASSIFY_TIMEOUT_MS = 8000;

const WEEKDAYS_DE = [
  "Sonntag",
  "Montag",
  "Dienstag",
  "Mittwoch",
  "Donnerstag",
  "Freitag",
  "Samstag",
];

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * What the AI may set on a new entry. `date` and `time` only for an event.
 * `request` is no entry type: the text is a request for the assistant.
 */
export type CaptureClassification =
  | {
      type: EntryType;
      date?: string;
      time?: string;
      deadline?: string;
      repeat?: string;
    }
  | { type: "request" };

/** The system prompt, with today's local date so „morgen“ can be resolved. */
export function captureClassifyPrompt(now: Date): string {
  const today = localDateKey(now);
  const weekday = WEEKDAYS_DE[now.getDay()];
  return [
    "You sort one short personal note into a type.",
    `Today is ${weekday}, ${today}.`,
    "Types:",
    '- "event": an appointment at a day (and maybe a time), e.g. "morgen 10 Uhr Zahnarzt".',
    '- "task": something the writer must do, e.g. "Steuererklärung abgeben bis Freitag".',
    '- "request": an instruction to the assistant to look something up or to run a tool now, e.g. "Lade https://example.org/v mit reelbox herunter" or "Was habe ich im November für Lebensmittel ausgegeben?".',
    '- "note": anything else: a thought, an observation, a fact.',
    'A text that asks to create a note, task or event is not a request: answer "note", "task" or "event" for it.',
    "Answer with one JSON object and nothing else:",
    '{"type":"note|task|event|request","date":"YYYY-MM-DD"|null,"time":"HH:MM"|null,"deadline":"YYYY-MM-DD"|null,"repeat":"1d|1w|2w|1m|3m|1y"|null}',
    'For "event": date is the day of the appointment, time its start (24 h) or null.',
    'For "task": deadline is the due day or null. repeat is how often the task comes back, a number and d, w, m or y ("monatlich" is "1m"), or null.',
    "Resolve relative days (heute, morgen, übermorgen, Freitag, nächste Woche) from today.",
    "If unsure, answer note.",
  ].join("\n");
}

/**
 * The classification in the model's reply, or null. Takes the first `{…}`
 * block, so a thinking model's `<think>` text or a code fence around the
 * JSON does no harm. Each field must have its exact form; a field that does
 * not fit its type is dropped, a wrong `type` drops the answer.
 */
export function parseCaptureClassification(
  reply: string,
): CaptureClassification | null {
  const withoutThinking = reply.replace(/<think>[\s\S]*?<\/think>/g, "");
  const match = withoutThinking.match(/\{[\s\S]*?\}/);
  if (!match) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(match[0]);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (
    r.type !== "note" &&
    r.type !== "task" &&
    r.type !== "event" &&
    r.type !== "request"
  ) {
    return null;
  }
  if (r.type === "request") return { type: "request" };
  if (r.type === "event") {
    if (!isDateKey(r.date)) return null; // an event without a day is no event
    const time =
      typeof r.time === "string" && TIME_RE.test(r.time) ? r.time : undefined;
    return { type: "event", date: r.date, ...(time ? { time } : {}) };
  }
  if (r.type === "task") {
    const repeat =
      typeof r.repeat === "string" ? repeatRuleOfMarker(r.repeat) : null;
    return {
      type: "task",
      ...(isDateKey(r.deadline) ? { deadline: r.deadline } : {}),
      ...(repeat ? { repeat } : {}),
    };
  }
  return { type: "note" };
}

/**
 * Asks the AI for the type of `content`. Never throws: a
 * failure is logged without the user's text and answers null. `stop` ends the
 * request when the owner stopped the capture (ADR-0007 decision 11).
 */
export async function classifyCapture(
  content: string,
  now: Date = new Date(),
  timeoutMs: number = CAPTURE_CLASSIFY_TIMEOUT_MS,
  stop?: AbortSignal,
): Promise<CaptureClassification | null> {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    const result = await runCompletion({
      system: captureClassifyPrompt(now),
      messages: [{ role: "user", content }],
      signal: stop ? AbortSignal.any([timeout, stop]) : timeout,
    });
    const parsed = parseCaptureClassification(result.content);
    if (!parsed) {
      // The reply quotes the user's text, so it is not logged.
      console.warn("[ai] capture classification: unreadable reply");
    }
    return parsed;
  } catch {
    // The owner's stop is no failure: the route saves nothing then.
    if (stop?.aborted) return null;
    // `runCompletion` has logged the failure already.
    console.warn("[ai] capture classification failed; fixed rules decide");
    return null;
  }
}

/** `classifyCapture`, or null without a call when the switch is off. */
export async function classifyCaptureIfEnabled(
  settings: AppSettings,
  content: string,
  stop?: AbortSignal,
): Promise<CaptureClassification | null> {
  if (!settings.aiCaptureClassify) return null;
  return classifyCapture(
    content,
    new Date(),
    CAPTURE_CLASSIFY_TIMEOUT_MS,
    stop,
  );
}
