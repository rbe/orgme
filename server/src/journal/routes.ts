import { Router, type Request, type Response } from "express";
import { getStore } from "../core/store.ts";
import { getSettings } from "../settings/settings.ts";
import {
  upsertJournalEntry,
  readJournalFile,
  writeJournalFile,
  todayStr,
  currentTime,
  type ParsedJournalEntry,
} from "./markdown.ts";
import { indexJournalFile } from "./indexer.ts";
import { UnreadableDataFileError } from "../core/dataFile.ts";
import { detectType } from "../ai/typeDetect.ts";
import { isEventLength } from "../../../shared/src/journal/eventLength.ts";
import { isDateKey } from "../../../shared/src/kernel/dateKey.ts";
import {
  isRepeatRule,
  plainRepeatRule,
} from "../../../shared/src/journal/repeatRule.ts";
import { rememberPurgedEvent } from "../calendar/icloud/syncState.ts";
import { isValidJournalDate, journalPath } from "./dayFile.ts";
import { addDueTasks, settleRepeatRule } from "./repeatingTask.ts";
import { saveChangedEntry } from "./saveEntry.ts";
import { v4 as uuidv4 } from "uuid";

export const entriesRouter = Router();

/**
 * The index row exists but the entry is no longer in its markdown file — the
 * file was edited or deleted outside the app. Answering 200 here would report
 * a mutation that never happened, so every write path returns 404 instead.
 */
const ENTRY_GONE_FROM_FILE = "Eintrag nicht in der Journaldatei gefunden";

/**
 * The index row itself is gone. Every write path below (`PUT` / `DELETE` /
 * `purge` / `restore`) is a `useMutation` whose rejection the global
 * `MutationCache.onError` renders, so this is German. The two `GET` 404s stay
 * English: `GET /api/entries/:id` has no client caller at all, and no view
 * renders a query error body.
 */
const ENTRY_GONE =
  "Eintrag nicht gefunden — vermutlich zwischenzeitlich gelöscht";

const DATE_FIELD_LABELS = { deadline: "Frist", follow_up: "Wiedervorlage" };

/**
 * The German 400 message for the first of `deadline` / `follow_up` in `body`
 * that is set but not a real `YYYY-MM-DD` day, or `null` when both are fine.
 * Absent, `null` and `""` pass: `""` is how `PUT` clears a date.
 *
 * Both values are written into the entry heading, so an unchecked
 * `2026-10-01 deleted=1` added a `deleted=1` attribute and soft-deleted the
 * entry on the next read (ORGME-JOURNAL-ATTR-INJECTION).
 */
function invalidDateFieldError(body: Record<string, unknown>): string | null {
  for (const field of ["deadline", "follow_up"] as const) {
    const value = body[field];
    if (value === undefined || value === null || value === "") continue;
    if (!isDateKey(value)) {
      return `${DATE_FIELD_LABELS[field]} muss ein Datum im Format YYYY-MM-DD sein (z. B. 2026-09-13)`;
    }
  }
  return null;
}

/** The values each enum field of the entry heading may take. */
const HEADING_ENUMS = {
  type: { label: "Typ", values: ["note", "task", "event"] },
  priority: { label: "Priorität", values: ["high", "medium", "low"] },
  complexity: { label: "Komplexität", values: ["high", "medium", "low"] },
  status: { label: "Status", values: ["open", "ongoing", "finished"] },
} as const;

/**
 * The German 400 message for the first query value that is no whole number
 * of 0 or more, or `null`. `Number("abc")` answered an empty list with a 200.
 */
function invalidCountError(query: Record<string, unknown>): string | null {
  for (const [name, value] of Object.entries(query)) {
    if (value === undefined || value === "") continue;
    if (typeof value !== "string" || !/^\d+$/.test(value))
      return `${name} muss eine ganze Zahl ab 0 sein`;
  }
  return null;
}

/** The writer of the day file takes a text only. */
const CONTENT_NOT_TEXT = "Inhalt muss ein Text sein";

/** `HH:MM`, as `currentTime()` writes it. */
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The German 400 message for the first heading field in `body` that is set
 * but not allowed, or `null`. Every field is written into the entry heading
 * (`## 12:00 {type=… priority=…}`), so an unchecked `"high deleted=1"`
 * added an attribute of its own and the entry read back as deleted
 * (ORGME-JOURNAL-ATTR-OTHER-FIELDS, as ORGME-JOURNAL-ATTR-INJECTION for the
 * dates). Absent, `null` and `""` pass: `""` is how `PUT` clears a field.
 */
function invalidHeadingFieldError(
  body: Record<string, unknown>,
): string | null {
  for (const [field, { label, values }] of Object.entries(HEADING_ENUMS)) {
    const value = body[field];
    if (value === undefined || value === null || value === "") continue;
    if (!(values as readonly unknown[]).includes(value)) {
      return `${label} muss einer der Werte ${values.join(", ")} sein`;
    }
  }
  const time = body.time;
  if (time !== undefined && time !== null && time !== "") {
    if (typeof time !== "string" || !TIME_RE.test(time)) {
      return "Uhrzeit muss das Format HH:MM haben (z. B. 09:30)";
    }
  }
  return null;
}

const REPEATS_ONLY_TASK =
  "Nur eine Aufgabe kann sich wiederholen — bitte die Wiederholung entfernen oder den Typ Aufgabe wählen";

/**
 * The German 400 message for a `repeat` that is no rule as a person chooses
 * it, or `null`. `""` is how `PUT` ends a repetition. OrgMe alone writes the
 * suffix `@31`, so it is refused.
 */
function invalidRepeatError(repeat: unknown): string | null {
  if (repeat === undefined || repeat === null || repeat === "") return null;
  if (isRepeatRule(repeat) && plainRepeatRule(repeat) === repeat) return null;
  return "Wiederholung muss eine Zahl von 1 bis 99 mit d, w, m oder y sein (z. B. 1m für jeden Monat)";
}

/** The German 400 message for a `duration` that is no length, or `null`. */
function invalidLengthError(duration: unknown): string | null {
  if (duration === undefined || duration === null || duration === "")
    return null;
  if (isEventLength(duration)) return null;
  return "Dauer muss eine Zahl mit m für Minuten oder d für ganze Tage sein (z. B. 90m oder 2d)";
}

const ONLY_EVENT_HAS_LENGTH = "Nur ein Termin hat eine Dauer";

const ENTRY_CHANGED =
  "Der Eintrag wurde inzwischen geändert, zum Beispiel von einem Abgleich. Bitte neu öffnen und noch einmal ändern";

/**
 * True when the entry is no longer what the editor opened. Without this, a save
 * during a sync would send the old text back to iCloud (ADR-2027-01-01-rs6
 * rule 8).
 */
function hasChangedSince(
  opened: Record<string, unknown>,
  { meta, content }: ParsedJournalEntry,
  date: string,
): boolean {
  const now = { content, date, time: meta.time, duration: meta.duration };
  return Object.entries(now).some(
    ([field, value]) =>
      opened[field] !== undefined && (opened[field] ?? "") !== (value ?? ""),
  );
}

/** The type of an entry after its text changed. */
function typeOfEditedText(
  content: string,
  meta: ParsedJournalEntry["meta"],
): string {
  // Only the type button ends an event, or an edit would end its sync
  // (ADR-2027-01-01-rs6 rule 3).
  if (meta.type === "event") return "event";
  const detected = detectType(content);
  // The text of a repeating task needs no marker to stay a task.
  const staysTask = meta.type === "task" && isRepeatRule(meta.repeat);
  return detected === "note" && staysTask ? "task" : detected;
}

function entryWithEntities(id: string) {
  const store = getStore();
  const entry = store.getEntry(id);
  if (!entry) return null;
  return { ...entry, entities: store.getEntryEntities(id) };
}

// GET /api/entries
entriesRouter.get("/", (req, res) => {
  const store = getStore();
  const {
    date,
    deadline,
    dueUntil,
    followUpUntil,
    entityId,
    type,
    status,
    priority,
    complexity,
    deleted,
    limit,
    offset,
    finishedLimit,
  } = req.query as Record<string, string>;

  const countError = invalidCountError({ limit, offset, finishedLimit });
  if (countError) return res.status(400).json({ error: countError });
  for (const [name, day] of Object.entries({ dueUntil, followUpUntil }))
    if (day && !isDateKey(day))
      return res
        .status(400)
        .json({ error: `${name} muss ein Datum im Format YYYY-MM-DD sein` });

  const rows = store.queryEntries({
    date: date || undefined,
    deadline: deadline || undefined,
    dueUntil: dueUntil || undefined,
    followUpUntil: followUpUntil || undefined,
    entityId: entityId || undefined,
    type: type || undefined,
    status: status || undefined,
    priority: priority || undefined,
    complexity: complexity || undefined,
    deleted: deleted === "1" ? 1 : 0,
    limit: limit ? Number(limit) : undefined,
    offset: offset ? Number(offset) : undefined,
    finishedLimit: finishedLimit ? Number(finishedLimit) : undefined,
  });

  return res.json(store.withEntities(rows));
});

// GET /api/entries/:id
entriesRouter.get("/:id", (req, res) => {
  const e = entryWithEntities(req.params.id);
  if (!e) return res.status(404).json({ error: "Not found" });
  return res.json(e);
});

// POST /api/entries. The handler awaits the AI, and Express 4 does not
// catch a rejected promise, so a thrown write reaches the JSON 500 handler
// through `next`.
entriesRouter.post("/", async (req, res, next) => {
  try {
    await createEntry(req, res);
  } catch (err) {
    next(err);
  }
});

async function createEntry(req: Request, res: Response) {
  const store = getStore();
  const settings = getSettings();

  const body = req.body as {
    content: string;
    type?: string;
    date?: string;
    time?: string;
    priority?: string;
    complexity?: string;
    deadline?: string;
    follow_up?: string;
    repeat?: string;
    duration?: string;
    assigneeIds?: string[];
    mentionIds?: string[];
    classify?: boolean;
  };
  const {
    content,
    priority,
    complexity,
    follow_up,
    assigneeIds = [],
    mentionIds = [],
  } = body;
  let { type, date = todayStr(), time, deadline, repeat, duration } = body;

  if (!content)
    return res
      .status(400)
      .json({ error: "Inhalt fehlt — bitte Text für den Eintrag angeben" });
  if (typeof content !== "string")
    return res.status(400).json({ error: CONTENT_NOT_TEXT });
  if (!isValidJournalDate(date)) {
    return res.status(400).json({
      error: "Datum muss das Format YYYY-MM-DD haben (z. B. 2026-09-13)",
    });
  }
  const dateFieldError =
    invalidDateFieldError(req.body) ??
    invalidHeadingFieldError(req.body) ??
    invalidRepeatError(repeat) ??
    invalidLengthError(duration);
  if (dateFieldError) return res.status(400).json({ error: dateFieldError });
  if (repeat && type !== undefined && type !== "task")
    return res.status(400).json({ error: REPEATS_ONLY_TASK });

  // The capture bar sends `classify` and leaves `type` out when the text has
  // no type marker. The AI then picks the type, and for an event its day and
  // time, for a task its Frist. A field the request names stays as sent
  // (ADR-0007 decision 10). No answer leaves the fixed rules.
  let detectedByAi = false;
  // The capture bar aborts the request on „Stopp“; then nothing is saved
  // (ADR-0007 decision 11).
  const stop = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) stop.abort();
  });
  if (
    body.classify === true &&
    type === undefined &&
    settings.aiCaptureClassify
  ) {
    // Loaded on first use: the AI client stays out of the journal's import
    // graph, which Node also loads with type stripping alone (routes.test.ts).
    const { classifyCaptureIfEnabled } =
      await import("../ai/captureClassify.ts");
    const ai = await classifyCaptureIfEnabled(settings, content, stop.signal);
    if (stop.signal.aborted) return;
    // A request for the assistant is no entry: nothing is saved, and the
    // capture bar offers to hand the text to the assistant panel.
    if (ai?.type === "request") return res.status(200).json({ request: true });
    if (ai) {
      detectedByAi = true;
      type = ai.type;
      if (ai.type === "event" && body.date === undefined && ai.date) {
        date = ai.date;
        if (body.time === undefined && ai.time) time = ai.time;
      }
      if (ai.type === "task" && deadline === undefined && ai.deadline) {
        deadline = ai.deadline;
      }
      // A phrase such as "every week" in a note or an event is only text.
      repeat = ai.type === "task" ? repeat || ai.repeat : undefined;
    }
  }
  if (type === undefined && repeat) type = "task";
  if (type === undefined)
    type = body.classify === true ? detectType(content) : "note";
  if (repeat) deadline ||= todayStr();

  if (duration && type !== "event")
    return res.status(400).json({ error: ONLY_EVENT_HAS_LENGTH });
  // The time of typing says nothing about an event on another day.
  if (type === "event" && !time && date !== todayStr()) duration ||= "1d";

  const id = uuidv4();
  // Local clock, like the file name (`todayStr`): `toISOString()` gave the
  // UTC time of day (ORGME-JOURNAL-UTC-TIME).
  const entryTime = time || currentTime(); // "" is no time either
  const filePath = journalPath(settings.dataDir, date);

  // Build refs for the journal file
  const allEntityIds = [...new Set([...assigneeIds, ...mentionIds])];
  const refs: Record<string, string> = {};
  for (const eid of allEntityIds) {
    const ent = store.getEntity(eid);
    if (ent) refs[`${ent.type === "person" ? "@" : "#"}${ent.name}`] = eid;
  }

  const assigneeNames = assigneeIds
    .map((eid) => store.getEntity(eid)?.name)
    .filter(Boolean)
    .map((n) => `@${n}`) as string[];

  upsertJournalEntry(
    filePath,
    date,
    {
      meta: {
        id,
        type: type as any,
        time: entryTime,
        assigneeNames,
        deadline,
        follow_up,
        repeat: repeat || undefined,
        duration: duration || undefined,
        priority: priority as any,
        complexity: complexity as any,
        status: "open",
      },
      content,
    },
    refs,
  );

  indexJournalFile(filePath);
  store.save();

  const created = { ...entryWithEntities(id), detectedByAi };
  if (repeat) addDueTasks(todayStr());
  return res.status(201).json(created);
}

// PUT /api/entries/:id
entriesRouter.put("/:id", (req, res) => {
  const store = getStore();
  const settings = getSettings();
  const row = store.getEntry(req.params.id);
  if (!row) return res.status(404).json({ error: ENTRY_GONE });

  const {
    status,
    priority,
    complexity,
    deadline,
    follow_up,
    repeat,
    content,
    type,
    date,
    time,
    duration,
    opened,
  } = req.body as any;
  if (date !== undefined && !isValidJournalDate(date)) {
    return res.status(400).json({
      error: "Datum muss das Format YYYY-MM-DD haben (z. B. 2026-09-13)",
    });
  }
  const dateFieldError =
    invalidDateFieldError(req.body) ??
    invalidHeadingFieldError(req.body) ??
    invalidRepeatError(repeat) ??
    invalidLengthError(duration);
  if (dateFieldError) return res.status(400).json({ error: dateFieldError });
  if (content !== undefined && typeof content !== "string")
    return res.status(400).json({ error: CONTENT_NOT_TEXT });
  const oldFilePath = journalPath(settings.dataDir, row.date);

  const journal = readJournalFile(oldFilePath);
  const idx = journal.entries.findIndex((e) => e.meta.id === req.params.id);
  if (idx < 0) {
    return res.status(404).json({ error: ENTRY_GONE_FROM_FILE });
  }
  const e = journal.entries[idx];
  if (
    opened &&
    hasChangedSince(opened, e, journal.date) &&
    // The answer of a write can get lost, and the editor then sends it again.
    hasChangedSince({ content, date, time, duration }, e, journal.date)
  )
    return res.status(409).json({ error: ENTRY_CHANGED });
  const before = { ...e.meta };
  if (status !== undefined) e.meta.status = status;
  if (priority !== undefined) e.meta.priority = priority || undefined; // "" clears
  if (complexity !== undefined) e.meta.complexity = complexity || undefined; // "" clears
  if (deadline !== undefined) e.meta.deadline = deadline || undefined; // "" clears
  if (follow_up !== undefined) e.meta.follow_up = follow_up || undefined; // "" clears
  if (time) e.meta.time = time;
  if (duration !== undefined) e.meta.duration = duration || undefined; // "" clears
  if (content !== undefined) {
    e.content = content;
    e.meta.type = (type as any) ?? typeOfEditedText(content, e.meta);
    if (e.meta.type !== "task") e.meta.status = "open";
  } else if (type !== undefined) {
    e.meta.type = type;
    if (e.meta.type !== "task") e.meta.status = "open";
  }

  if (repeat && e.meta.type !== "task")
    return res.status(400).json({ error: REPEATS_ONLY_TASK });
  if (duration && e.meta.type !== "event")
    return res.status(400).json({ error: ONLY_EVENT_HAS_LENGTH });
  settleRepeatRule(e.meta, before, { repeat: repeat ?? undefined }, todayStr());
  saveChangedEntry(settings.dataDir, journal, e, date ?? row.date);
  store.save();
  if (e.meta.repeat) addDueTasks(todayStr());
  return res.json(entryWithEntities(req.params.id));
});

// DELETE /api/entries/:id (soft)
entriesRouter.delete("/:id", (req, res) => {
  const store = getStore();
  const settings = getSettings();
  const row = store.getEntry(req.params.id);
  if (!row) return res.status(404).json({ error: ENTRY_GONE });

  const filePath = journalPath(settings.dataDir, row.date);
  const journal = readJournalFile(filePath);
  const idx = journal.entries.findIndex((e) => e.meta.id === req.params.id);
  if (idx < 0) {
    return res.status(404).json({ error: ENTRY_GONE_FROM_FILE });
  }

  journal.entries[idx].meta.deleted = true;
  writeJournalFile(filePath, journal);

  indexJournalFile(filePath);
  store.save();
  return res.json({ ok: true });
});

// POST /api/entries/:id/purge  — permanent hard delete
entriesRouter.post("/:id/purge", (req, res) => {
  const store = getStore();
  const settings = getSettings();
  const row = store.getEntry(req.params.id);
  if (!row) return res.status(404).json({ error: ENTRY_GONE });

  const filePath = journalPath(settings.dataDir, row.date);
  const journal = readJournalFile(filePath);
  const idx = journal.entries.findIndex((e) => e.meta.id === req.params.id);
  // First, so a damaged state of the sync keeps the event in the bin.
  try {
    rememberPurgedEvent(settings.dataDir, req.params.id);
  } catch (err) {
    // Another entry hardly ever has an event at iCloud, and the bin must work.
    if (row.type === "event" || !(err instanceof UnreadableDataFileError))
      throw err;
    console.error(`[icloud] A purge was not remembered: ${err.message}`);
  }
  // Unlike PUT/DELETE/restore this stays lenient on `idx < 0`: purge asks for
  // the row to be gone, and a row whose markdown block already vanished is
  // exactly the ghost the recycle bin needs to be able to clear. 404 here
  // would strand it forever.
  if (idx >= 0) {
    journal.entries.splice(idx, 1);
    writeJournalFile(filePath, journal);
  }

  indexJournalFile(filePath);
  store.purgeEntry(req.params.id);
  store.save();
  return res.json({ ok: true });
});

// POST /api/entries/:id/restore
entriesRouter.post("/:id/restore", (req, res) => {
  const store = getStore();
  const settings = getSettings();
  const row = store.getEntry(req.params.id);
  if (!row) return res.status(404).json({ error: ENTRY_GONE });

  const filePath = journalPath(settings.dataDir, row.date);
  const journal = readJournalFile(filePath);
  const idx = journal.entries.findIndex((e) => e.meta.id === req.params.id);
  if (idx < 0) {
    return res.status(404).json({ error: ENTRY_GONE_FROM_FILE });
  }

  journal.entries[idx].meta.deleted = false;
  writeJournalFile(filePath, journal);

  indexJournalFile(filePath);
  store.save();
  if (journal.entries[idx].meta.repeat) addDueTasks(todayStr());
  return res.json({ ok: true });
});
