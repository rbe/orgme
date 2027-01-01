import { Router, type Request, type Response } from "express";
import { getStore } from "../core/store.ts";
import { getSettings } from "../settings/settings.ts";
import {
  upsertJournalEntry,
  readJournalFile,
  writeJournalFile,
  todayStr,
  currentTime,
  type ParsedJournal,
  type ParsedJournalEntry,
} from "./markdown.ts";
import { indexJournalFile } from "./indexer.ts";
import { detectType } from "../ai/typeDetect.ts";
import { isDateKey } from "../../../shared/src/kernel/dateKey.ts";
import {
  isRepeatRule,
  plainRepeatRule,
} from "../../../shared/src/journal/repeatRule.ts";
import {
  finishesRepetition,
  nextTaskOf,
  settleRepeatRule,
  takesFinishBack,
} from "./repeatingTask.ts";
import { v4 as uuidv4 } from "uuid";
import path from "path";

export const entriesRouter = Router();

const JOURNAL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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

/** True for a well-formed `YYYY-MM-DD` journal date (guards `journalPath`). */
export function isValidJournalDate(date: unknown): date is string {
  return typeof date === "string" && JOURNAL_DATE_RE.test(date);
}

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

function journalPath(dataDir: string, date: string) {
  if (!isValidJournalDate(date)) {
    throw new Error(`Invalid journal date: ${date}`);
  }
  const year = date.slice(0, 4);
  return path.join(dataDir, "journal", year, `${date}.md`);
}

/** The refs `entry` resolves names through: its assignees and the @/# names in its text. */
function refsUsedBy(
  entry: ParsedJournalEntry,
  refs: Record<string, string>,
): Record<string, string> {
  // Without their case, as the index links them.
  const assignees = (entry.meta.assigneeNames ?? []).join("\n").toLowerCase();
  const text = `${assignees}\n${entry.content.toLowerCase()}`;
  return Object.fromEntries(
    Object.entries(refs).filter(([name]) => text.includes(name.toLowerCase())),
  );
}

/** A hand-written deadline that is no date has no next one. */
const DEADLINE_WITHOUT_NEXT =
  "Die Frist dieser Aufgabe ist kein Datum, darum gibt es keine nächste Frist — bitte die Frist korrigieren";

/**
 * Writes the next task of the finished `task` into the day file of today, and
 * names it in `task`. `journal` is the day of `task`, which the caller writes
 * afterwards, also when the task moves to another day: a failure between the two writes leaves one task too many, and
 * never ends the repetition. False when there is no next deadline.
 */
function addNextTask(
  task: ParsedJournalEntry,
  journal: ParsedJournal,
  journalFile: string,
): boolean {
  const next = nextTaskOf(task, uuidv4(), currentTime());
  if (!next) return false;
  task.meta.next = next.meta.id;
  const today = todayStr();
  const todayFile = journalPath(getSettings().dataDir, today);
  upsertJournalEntry(todayFile, today, next, refsUsedBy(next, journal.refs));
  if (todayFile === journalFile) journal.entries.push(next);
  else indexJournalFile(todayFile);
  return true;
}

/**
 * Moves the next task of `task` to the recycle bin, because the owner opened
 * `task` again. A next task that the owner already works on stays.
 */
function takeNextTaskBack(
  task: ParsedJournalEntry,
  journal: ParsedJournal,
  journalFile: string,
): void {
  const row = getStore().getEntry(task.meta.next ?? "");
  const nextFile = row && journalPath(getSettings().dataDir, row.date);
  const nextJournal =
    nextFile === journalFile ? journal : nextFile && readJournalFile(nextFile);
  const next =
    nextJournal &&
    nextJournal.entries.find(({ meta }) => meta.id === task.meta.next);
  if (next && !next.meta.deleted && next.meta.status !== "open") return;
  task.meta.next = undefined;
  if (!next || next.meta.deleted) return;
  next.meta.deleted = true;
  if (nextFile && nextJournal && nextFile !== journalFile) {
    writeJournalFile(nextFile, nextJournal);
    indexJournalFile(nextFile);
  }
}

/** The type of an entry after its text changed. */
function typeOfEditedText(
  content: string,
  meta: ParsedJournalEntry["meta"],
): string {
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
  if (dueUntil && !isDateKey(dueUntil))
    return res
      .status(400)
      .json({ error: "dueUntil muss ein Datum im Format YYYY-MM-DD sein" });

  const rows = store.queryEntries({
    date: date || undefined,
    deadline: deadline || undefined,
    dueUntil: dueUntil || undefined,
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
  let { type, date = todayStr(), time, deadline, repeat } = body;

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
    invalidRepeatError(repeat);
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

  return res.status(201).json({ ...entryWithEntities(id), detectedByAi });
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
  } = req.body as any;
  if (date !== undefined && !isValidJournalDate(date)) {
    return res.status(400).json({
      error: "Datum muss das Format YYYY-MM-DD haben (z. B. 2026-09-13)",
    });
  }
  const dateFieldError =
    invalidDateFieldError(req.body) ??
    invalidHeadingFieldError(req.body) ??
    invalidRepeatError(repeat);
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
  const before = { ...e.meta };
  if (status !== undefined) e.meta.status = status;
  if (priority !== undefined) e.meta.priority = priority || undefined; // "" clears
  if (complexity !== undefined) e.meta.complexity = complexity || undefined; // "" clears
  if (deadline !== undefined) e.meta.deadline = deadline || undefined; // "" clears
  if (follow_up !== undefined) e.meta.follow_up = follow_up || undefined; // "" clears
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
  settleRepeatRule(e.meta, before, { repeat: repeat ?? undefined }, todayStr());
  const hasNext = store.getEntry(e.meta.next ?? "")?.deleted === 0;
  if (finishesRepetition(e.meta, before, hasNext)) {
    if (!addNextTask(e, journal, oldFilePath))
      return res.status(400).json({ error: DEADLINE_WITHOUT_NEXT });
  } else if (takesFinishBack(e.meta, before))
    takeNextTaskBack(e, journal, oldFilePath);

  if (date !== undefined && date !== row.date) {
    // Move entry to a different day's file. The target is written first, so
    // a failure leaves the entry where it was rather than in neither file,
    // and the refs its assignees and mentions resolve through go with it —
    // passing `{}` dropped every entity link on a move
    // (ORGME-MARKDOWN-ROUNDTRIP).
    const newFilePath = journalPath(settings.dataDir, date);
    upsertJournalEntry(newFilePath, date, e, refsUsedBy(e, journal.refs));

    journal.entries.splice(idx, 1);
    writeJournalFile(oldFilePath, journal);
    indexJournalFile(oldFilePath);
    indexJournalFile(newFilePath);
  } else {
    writeJournalFile(oldFilePath, journal);
    indexJournalFile(oldFilePath);
  }

  store.save();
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
  return res.json({ ok: true });
});
