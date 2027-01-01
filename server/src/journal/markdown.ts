/**
 * Markdown read/write service.
 * Entity files:  data/entities/{uuid}.md
 * Journal files: data/journal/YYYY-MM-DD.md
 *
 * Journal entry heading format:
 *   ## HH:MM {id=<uuid> type=<note|task|event> [assignees=@a,@b] [deadline=YYYY-MM-DD] [follow_up=YYYY-MM-DD] [priority=high|medium|low] [complexity=high|medium|low] [repeat=1m] [duration=90m] [location=...] status=open|ongoing|finished}
 */

import matter from "gray-matter";
import fs from "fs";
import path from "path";
import { atomicWriteFileSync } from "../core/atomicWrite.ts";
import { UnreadableDataFileError } from "../core/dataFile.ts";
import { localDateKey } from "../../../shared/src/kernel/dateKey.ts";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface EntityFrontmatter {
  id: string;
  type: "person" | "topic";
  name: string;
  created: string;
  deleted?: boolean;
}

export interface EntryMeta {
  id: string;
  type: "note" | "task" | "event";
  time?: string;
  assigneeNames?: string[]; // @-names (resolved via refs in frontmatter)
  deadline?: string;
  follow_up?: string;
  priority?: "high" | "medium" | "low";
  complexity?: "high" | "medium" | "low";
  /** The repeat rule as the file holds it, also when it is no valid rule. */
  repeat?: string;
  /** The length of an event as the file holds it, also when it is none. */
  duration?: string;
  /** The place of an event. It comes from iCloud, so it can hold any sign. */
  location?: string;
  status?: "open" | "ongoing" | "finished";
  deleted?: boolean;
}

export interface ParsedJournalEntry {
  meta: EntryMeta;
  content: string;
}

export interface ParsedJournal {
  date: string;
  refs: Record<string, string>; // "@Alice" -> uuid, "#ProjectX" -> uuid
  entries: ParsedJournalEntry[];
  /**
   * Every frontmatter key as read, in file order. Written back with `date`
   * and `refs` updated in place, so keys the app does not model (`mood:`,
   * `tags:` …) survive a write. Absent for a file that does not exist yet.
   */
  frontmatter?: Record<string, unknown>;
  /** Text before the first entry heading, written back verbatim. */
  preamble?: string;
}

/**
 * Markdown files are the source of truth (ADR-0011) and meant to be edited by
 * hand, so a write keeps everything it does not model (ORGME-MARKDOWN-ROUNDTRIP).
 * Before, every write regenerated the file from what the parser understood:
 * adding an entry to a hand-written day deleted the text above the first
 * heading and every frontmatter key but `date` and `refs`, and renaming a
 * person replaced their notes with `# {name}` and dropped `aliases:`.
 *
 * YAML comments in the `---` block are still not kept — the YAML library
 * re-dumps the keys.
 */

/**
 * `gray-matter` with its cache off. Called without options it caches every
 * input *before* parsing it, so after a YAML error the next read of the same
 * text returned `data: {}` without throwing, and the next write dropped the
 * owner's frontmatter. The cache also held every version of every file. A
 * `---` block that does not parse is an `UnreadableDataFileError`: the file
 * is reported, and nothing writes over it.
 */
function parseMarkdown(
  filePath: string,
  raw: string,
): { data: Record<string, unknown>; content: string } {
  try {
    const { data, content } = matter(raw, {});
    return { data: data as Record<string, unknown>, content };
  } catch (e) {
    throw new UnreadableDataFileError(filePath, "frontmatter", e);
  }
}

/**
 * `content` below a `---` block with `data`. `matter.stringify` parses a plain
 * string again, so a text that starts with `---` became frontmatter keys and
 * was gone, or the write failed.
 */
function stringifyMarkdown(
  content: string,
  data: Record<string, unknown>,
): string {
  return matter.stringify({ content }, data);
}

// ─── Entity files ─────────────────────────────────────────────────────────────

export function readEntityFile(
  filePath: string,
): EntityFrontmatter & { body: string } {
  const raw = fs.readFileSync(filePath, "utf-8");
  const { data, content } = parseMarkdown(filePath, raw);
  return { ...(data as unknown as EntityFrontmatter), body: content.trim() };
}

/**
 * Create a new entity file. An existing one is changed with
 * `updateEntityFile`, which keeps what this would overwrite.
 */
export function writeEntityFile(
  filePath: string,
  fm: EntityFrontmatter,
  body = "",
) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const out = stringifyMarkdown(body || `# ${fm.name}\n`, { ...fm });
  atomicWriteFileSync(filePath, out);
}

/**
 * Merge `patch` into an existing entity file and write it back, keeping every
 * frontmatter key the app does not model and the body. When the body starts
 * with the generated `# {old name}` heading, only that line follows a rename.
 * Returns `false` (and writes nothing) when the file does not exist.
 */
export function updateEntityFile(
  filePath: string,
  patch: Partial<EntityFrontmatter>,
): boolean {
  if (!fs.existsSync(filePath)) return false;
  const raw = fs.readFileSync(filePath, "utf-8");
  const { data, content } = parseMarkdown(filePath, raw);
  let body = content;
  if (patch.name !== undefined && typeof data.name === "string") {
    const heading = `# ${data.name}`;
    const start = content.replace(/^\n+/, "");
    if (start === heading || start.startsWith(`${heading}\n`)) {
      body = content.replace(heading, `# ${patch.name}`);
    }
  }
  atomicWriteFileSync(filePath, stringifyMarkdown(body, { ...data, ...patch }));
  return true;
}

// ─── Journal files ────────────────────────────────────────────────────────────

/**
 * `date:` as a `YYYY-MM-DD` key. An unquoted `date: 2026-09-01` (Obsidian
 * writes these) parses as a `Date` at UTC midnight, which used to reach the
 * index and crash every sort of the entry list; its UTC calendar date is the
 * date that was written.
 */
function journalDateOf(value: unknown, filePath: string): string {
  if (typeof value === "string") return value;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return path.basename(filePath, ".md");
}

/** The start of an entry heading, `## HH:MM {`, as `readJournalFile` splits at it. */
const HEADING_START = String.raw`## \d{2}:\d{2} \{`;
const HEADING_START_RE = new RegExp(`^(?=${HEADING_START})`, "gm");
const ESCAPED_HEADING_RE = new RegExp(
  String.raw`^\\(?=\\*${HEADING_START})`,
  "gm",
);
/**
 * The `---` that a hand-written file may have between two entries. No `m`
 * flag: with it, `$` matched every line end, so the first horizontal rule
 * *inside* an entry was deleted on the next write.
 */
const TRAILING_SEPARATOR_RE = /\n---\s*$/;

/**
 * The text of an entry as it goes into the day file (ORGME-JOURNAL-TEXT-HEADING).
 * A line that reads as an entry heading gets a backslash, or the next read
 * makes a second entry of it. A last line `---` gets a separator behind it,
 * because a read removes one. A heading without its closing brace stays as
 * the owner wrote it: the reader keeps it as text. The text is trimmed first,
 * as the reader does, so both see the same starts of lines.
 */
function escapeEntryText(content: string): string {
  const text = content.trim().replace(ESCAPED_HEADING_RE, "\\\\");
  const lastBrace = text.lastIndexOf("}");
  const escaped = text.replace(HEADING_START_RE, (_, at: number) =>
    at < lastBrace ? "\\" : "",
  );
  return TRAILING_SEPARATOR_RE.test(escaped) ? `${escaped}\n\n---` : escaped;
}

/** The text of an entry, from the lines below its heading in the day file. */
function unescapeEntryText(body: string): string {
  return body
    .trim()
    .replace(TRAILING_SEPARATOR_RE, "")
    .trim()
    .replace(ESCAPED_HEADING_RE, "");
}

/** Parse a YYYY-MM-DD.md journal file */
export function readJournalFile(filePath: string): ParsedJournal {
  if (!fs.existsSync(filePath)) return { date: "", refs: {}, entries: [] };

  const raw = fs.readFileSync(filePath, "utf-8");
  const { data, content } = parseMarkdown(filePath, raw);
  const date = journalDateOf(data.date, filePath);
  if (
    data.refs !== undefined &&
    (typeof data.refs !== "object" ||
      data.refs === null ||
      Array.isArray(data.refs))
  ) {
    // Writing it back as `{}` would lose it; refuse instead.
    throw new UnreadableDataFileError(filePath, "shape");
  }
  const refs = (data.refs ?? {}) as Record<string, string>;

  const entries: ParsedJournalEntry[] = [];
  let preamble = "";

  // Split on ## HH:MM {...} headings
  const headingRe = /^## (\d{2}:\d{2}) \{([^}]*)\}/m;
  const sections = content.split(/^(?=## \d{2}:\d{2} \{)/m);

  for (const section of sections) {
    const m = section.match(headingRe);
    if (!m) {
      // Not an entry: the text before the first heading, or a heading the
      // parser cannot read (a hand edit that lost its closing brace). It is
      // kept — attached to the entry above it — instead of dropped.
      const last = entries.at(-1);
      if (last) last.content += section;
      else preamble += section;
      continue;
    }

    const time = m[1];
    const attrs = parseAttrs(m[2]);

    entries.push({
      meta: {
        id: attrs.id ?? "",
        type: (attrs.type as EntryMeta["type"]) ?? "note",
        time,
        assigneeNames: attrs.assignees
          ? attrs.assignees.split(",").map((s: string) => s.trim())
          : [],
        deadline: attrs.deadline,
        follow_up: attrs.follow_up,
        priority: attrs.priority as EntryMeta["priority"],
        complexity: attrs.complexity as EntryMeta["complexity"],
        repeat: attrs.repeat,
        duration: attrs.duration,
        location: attrs.location && decodeAttr(attrs.location),
        status: (attrs.status as EntryMeta["status"]) ?? "open",
        deleted: attrs.deleted === "1",
      },
      content: section.slice(m[0].length),
    });
  }
  // Only now: a section that belongs to the entry above it is part of its text.
  for (const entry of entries) entry.content = unescapeEntryText(entry.content);

  return { date, refs, entries, frontmatter: data, preamble: preamble.trim() };
}

/**
 * `key=value` for an entry heading, quoted when the value holds whitespace:
 * `parseAttrs` reads an unquoted value only up to the first space, so
 * `assignees=@Anna Maria,@Bob` came back as `@Anna` and the next write
 * stored exactly that. A `"` inside a value cannot be quoted and becomes `'`.
 */
function attr(key: string, value: string): string {
  return /\s/.test(value)
    ? `${key}="${value.replace(/"/g, "'")}"`
    : `${key}=${value}`;
}

/**
 * A text from outside in an entry heading. A `}` ends the heading, a line
 * break ends the line, and a `"` ends the value, so each of them stands as
 * `%` and its number, as in a web address.
 */
function encodeAttr(value: string): string {
  return value.replace(/[%{}"\p{Cc}\u2028\u2029]/gu, (sign) =>
    encodeURIComponent(sign),
  );
}

/** A hand-written `%` that is no code stays as it is. */
function decodeAttr(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Write (or overwrite) a journal file from structured data */
export function writeJournalFile(filePath: string, journal: ParsedJournal) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  // Every key as read, with `date` and `refs` updated in place.
  const fm: Record<string, unknown> = {
    ...journal.frontmatter,
    date: journal.date,
    refs: journal.refs,
  };

  const sections = journal.entries.map((e) => {
    const { meta, content } = e;
    const time = meta.time ?? currentTime();
    const attrParts: string[] = [`id=${meta.id}`, `type=${meta.type}`];
    if (meta.assigneeNames?.length)
      attrParts.push(attr("assignees", meta.assigneeNames.join(",")));
    // Quoted like assignees: the routes accept only date keys, but a value
    // with a space would otherwise add an attribute of its own
    // (`2026-10-01 deleted=1`, ORGME-JOURNAL-ATTR-INJECTION).
    if (meta.deadline) attrParts.push(attr("deadline", meta.deadline));
    if (meta.follow_up) attrParts.push(attr("follow_up", meta.follow_up));
    if (meta.priority) attrParts.push(`priority=${meta.priority}`);
    if (meta.complexity) attrParts.push(`complexity=${meta.complexity}`);
    if (meta.repeat) attrParts.push(attr("repeat", meta.repeat));
    if (meta.duration) attrParts.push(attr("duration", meta.duration));
    if (meta.location)
      attrParts.push(attr("location", encodeAttr(meta.location)));
    attrParts.push(`status=${meta.status ?? "open"}`);
    if (meta.deleted) attrParts.push(`deleted=1`);

    return `## ${time} {${attrParts.join(" ")}}\n\n${escapeEntryText(content)}`;
  });

  const blocks = journal.preamble ? [journal.preamble, ...sections] : sections;
  const out = stringifyMarkdown(blocks.join("\n\n"), fm);
  atomicWriteFileSync(filePath, out);
}

/** Upsert a single entry within a journal file */
export function upsertJournalEntry(
  filePath: string,
  date: string,
  entry: ParsedJournalEntry,
  refs: Record<string, string>,
) {
  let journal: ParsedJournal;
  if (fs.existsSync(filePath)) {
    journal = readJournalFile(filePath);
  } else {
    journal = { date, refs: {}, entries: [] };
  }

  // Merge refs
  journal.refs = { ...journal.refs, ...refs };

  // Upsert entry by id
  const idx = journal.entries.findIndex((e) => e.meta.id === entry.meta.id);
  if (idx >= 0) {
    journal.entries[idx] = entry;
  } else {
    journal.entries.push(entry);
  }

  writeJournalFile(filePath, journal);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function parseAttrs(str: string): Record<string, string> {
  const result: Record<string, string> = {};
  // match key=value pairs (value may be quoted or unquoted, no spaces unless quoted)
  const re = /(\w+)=(?:"([^"]*)"|(\S+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(str)) !== null) {
    result[m[1]] = m[2] ?? m[3];
  }
  return result;
}

/** Local time of day as `HH:MM` — the time an entry gets when none is given. */
export function currentTime(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

/**
 * Local calendar date — journal files are named after the user's day, and
 * `currentTime()` above already uses the local clock. Deriving the file name
 * from `toISOString()` (UTC) filed late-evening entries under yesterday.
 */
export function todayStr(): string {
  return localDateKey();
}
