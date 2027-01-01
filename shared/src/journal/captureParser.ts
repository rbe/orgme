/**
 * Capture bar parser.
 *
 * Input: "Met with @Alice about #ProjectX !2026-04-01 ~2026-04-10 high"
 * Output: structured CreateEntry data
 */

import type { EntryType, Priority, Complexity } from "./journalTypes.ts";
import { repeatRuleOfMarker, repeatRuleOfPhrase } from "./repeatRule.ts";
import { isDateKey, localDateKey } from "../kernel/dateKey.ts";

export interface ParsedCapture {
  content: string; // raw text (kept as-is for markdown)
  type: EntryType;
  mentionNames: string[]; // names without sigil, e.g. ["Alice", "ProjectX"]
  mentionSigils: string[]; // sigils, e.g. ["@", "#"]
  deadline?: string;
  follow_up?: string;
  priority?: Priority;
  complexity?: Complexity;
  /**
   * The repeat rule (ADR-2027-01-01-6ey). A marker such as `!monthly` makes
   * the entry a task. With only a phrase such as "every month" the type stays
   * "note", and the server decides it.
   */
  repeat?: string;
}

const DATE_RE = /\b(\d{4}-\d{2}-\d{2})\b/;

/**
 * One @mention or #tag name: letters and digits of any script, `_` and `-`.
 * Build regexes from it with the `u` flag. `\w` is ASCII only, so `@Jürgen`
 * was read, and highlighted, as `@J` (ORGME-MENTION-UNICODE,
 * ORGME-MENTION-HIGHLIGHT-ASCII). The client highlighting uses this too.
 */
export const MENTION_NAME = String.raw`[\p{L}\p{N}_-]+`;
const RELATIVE_RE = /^\+(\d+)$/;

const LEVEL_MAP: Record<string, string> = { h: "high", m: "medium", l: "low" };
function expandLevel(s: string): string {
  return LEVEL_MAP[s.toLowerCase()] ?? s.toLowerCase();
}

const isoDate = localDateKey;

function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

/**
 * Resolve named/relative shorthands → YYYY-MM-DD, or `null` when `word` is not
 * a shorthand at all.
 *
 * `null` rather than the word itself is the point: this used to fall through
 * to `return word`, so `!dringend` produced `deadline: "dringend"` — a
 * non-date in a date field — while the caller also deleted the word from the
 * note. The caller now leaves an unresolved token in the text instead.
 */
function resolveShortDate(word: string): string | null {
  const w = word.toLowerCase();
  const now = new Date();

  if (w === "today" || w === "tod") return isoDate(now);
  if (w === "tomorrow" || w === "tom") return isoDate(addDays(now, 1));
  if (w === "eow") {
    // next Friday (or today if already Friday). `diff` is already 0 on a
    // Friday; the old `diff || 7` turned that zero into a full week, so on the
    // one day the comment singles out the code did the opposite of what it
    // says. Saturday still falls through to `6` → the coming Friday.
    const dow = now.getDay(); // 0=Sun
    const diff = dow <= 5 ? 5 - dow : 6; // Friday=5
    return isoDate(addDays(now, diff));
  }
  if (w === "eom") {
    const eom = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return isoDate(eom);
  }

  const relMatch = word.match(RELATIVE_RE);
  if (relMatch) return isoDate(addDays(now, parseInt(relMatch[1], 10)));

  const days: Record<string, number> = {
    sun: 0,
    mon: 1,
    tue: 2,
    wed: 3,
    thu: 4,
    fri: 5,
    sat: 6,
  };
  const target = days[w];
  if (target !== undefined) {
    const diff = (target - now.getDay() + 7) % 7 || 7;
    return isoDate(addDays(now, diff));
  }

  return null;
}

/**
 * A real date for `raw`, or `null`. An ISO-shaped string must also name a real
 * day: `2026-02-30` matches the shape but is not a date, and used to be stored
 * as a deadline verbatim.
 */
function parseDate(raw: string): string | null {
  const isoMatch = raw.match(DATE_RE);
  if (isoMatch) return isDateKey(isoMatch[1]) ? isoMatch[1] : null;
  return resolveShortDate(raw);
}

/**
 * Extract every `<sigil>date` token, consuming only the ones that resolve.
 *
 * `\+\d+` is its own alternative because `\w` does not match `+`: under the
 * old `(ISO|\w+)` pattern `!+3` was never captured, so the `+n` shorthand that
 * `resolveShortDate` implements was unreachable and the text stayed put.
 *
 * A token that does not resolve is **returned unchanged** — left in the note —
 * rather than deleted. Consuming only real dates is what makes it safe for the
 * sigil to match arbitrary words at all.
 */
function extractDates(
  text: string,
  sigil: "!" | "~",
): { text: string; date: string | undefined } {
  let date: string | undefined;
  const re = new RegExp(`\\${sigil}(\\d{4}-\\d{2}-\\d{2}|\\+\\d+|\\w+)`, "g");
  const out = text.replace(re, (match: string, token: string) => {
    const resolved = parseDate(token);
    if (resolved === null) return match;
    date = resolved;
    return "";
  });
  return { text: out, date };
}

/** Extract each `!monthly` or `!2w`. Any other `!word` stays for the dates. */
function extractRepeatMarkers(text: string): {
  text: string;
  markers: string[];
  rule?: string;
} {
  const markers: string[] = [];
  let rule: string | undefined;
  const out = text.replace(
    /(^|\s)!([\p{L}\d]+)(?=$|[\s.,;:])/gu,
    (match: string, before: string, word: string) => {
      const found = repeatRuleOfMarker(word);
      if (!found) return match;
      rule = found;
      markers.push(`!${word}`);
      return before;
    },
  );
  return { text: out, markers, rule };
}

/**
 * An event does not repeat: a marker behind `event:` stays where it is, and
 * one before it goes to the end, because the text must start with `event:`.
 */
function textOfEvent(input: string): string {
  const at = input.search(/event:/i);
  const { text, markers } = extractRepeatMarkers(input.slice(0, at));
  return [text + input.slice(at), ...markers].join(" ");
}

export function parseCapture(input: string): ParsedCapture {
  const { text, rule } = extractRepeatMarkers(input);
  const parsed = parseMarkers(text, rule);
  return rule && parsed.type === "event"
    ? parseMarkers(textOfEvent(input))
    : parsed;
}

/** Reads `input`, whose repeat marker is out of the text and is `rule`. */
function parseMarkers(input: string, rule?: string): ParsedCapture {
  let priority: Priority | undefined;
  let complexity: Complexity | undefined;
  const mentionNames: string[] = [];
  const mentionSigils: string[] = [];

  // Extract !date (deadline) and ~date (follow_up)
  const afterDeadline = extractDates(input, "!");
  const afterFollowUp = extractDates(afterDeadline.text, "~");
  const deadline = afterDeadline.date;
  const follow_up = afterFollowUp.date;
  let text = afterFollowUp.text;

  // Extract combined WSJF shorthand: %(complexity,priority)  e.g. %(low,high) or %(l,h)
  text = text.replace(
    /%\((high|medium|low|h|m|l),(high|medium|low|h|m|l)\)/gi,
    (_, c, p) => {
      complexity = expandLevel(c) as Complexity;
      priority = expandLevel(p) as Priority;
      return "";
    },
  );

  // Extract individual complexity: %high, %medium, %low (or %h, %m, %l)
  text = text.replace(/%(high|medium|low|h|m|l)\b/gi, (_, c) => {
    complexity = expandLevel(c) as Complexity;
    return "";
  });

  // Extract individual priority prefix: ^high, ^medium, ^low (or ^h, ^m, ^l)
  text = text.replace(/\^(high|medium|low|h|m|l)\b/gi, (_, p) => {
    priority = expandLevel(p) as Priority;
    return "";
  });

  // A bare priority keyword (backward compat) only as the last token, after
  // at least one other, and only when no `^` / `%(…)` priority was given.
  // Taking every bare "high" / "medium" / "low" deleted ordinary words:
  // "Low-Carb" became "-Carb" (ORGME-CAPTURE-PRIORITY-WORDS). `\s` before
  // the word (not `\b`) keeps a hyphenated "…-low" as text.
  if (!priority) {
    text = text.replace(/\s(high|medium|low)\s*$/i, (_, p: string) => {
      priority = p.toLowerCase() as Priority;
      return "";
    });
  }

  // Collect @mentions and #tags (don't remove — keep in content for markdown).
  // Same class as `mentionRe` in `server/src/journal/indexer.ts`, which links
  // what this collects.
  const mentionRe = new RegExp(`([@#])(${MENTION_NAME})`, "gu");
  let m: RegExpExecArray | null;
  while ((m = mentionRe.exec(input)) !== null) {
    if (!mentionNames.includes(m[2])) {
      mentionSigils.push(m[1]);
      mentionNames.push(m[2]);
    }
  }

  // Normalise "- [ ] text" → "[ ] text" (drop the leading dash)
  const trimmed = text.replace(/\s{2,}/g, " ").trim();
  const content = trimmed.replace(/^[-*]\s*(\[[ xX]?\])/, "$1");

  const isEvent = /^event:/i.test(content);
  const isTask =
    !isEvent &&
    (/^[-*]?\s*\[\s*\]/.test(content) ||
      /^todo:/i.test(content) ||
      !!deadline ||
      !!rule);

  return {
    content,
    type: isEvent ? "event" : isTask ? "task" : "note",
    mentionNames,
    mentionSigils,
    deadline,
    follow_up,
    priority,
    complexity,
    repeat: isEvent
      ? undefined
      : (rule ?? repeatRuleOfPhrase(content) ?? undefined),
  };
}

const ASSISTANT_MARKER_RE = /^\s*ki:/i;

/**
 * The text after the marker `ki:`, which hands the input to the assistant
 * instead of saving an entry (ADR-0007 decision 10). Null without the marker;
 * "" for the marker alone. The text is sent as typed: no sigil is read.
 */
export function assistantRequestText(input: string): string | null {
  if (!ASSISTANT_MARKER_RE.test(input)) return null;
  return input.replace(ASSISTANT_MARKER_RE, "").trim();
}

/** Given cursor position in input, detect if we're after a ! or ~ date sigil */
export function getDateContext(
  input: string,
  cursorPos: number,
): { sigil: "!" | "~"; start: number; partial: string } | null {
  const before = input.slice(0, cursorPos);
  const match = before.match(/([!~])(\S*)$/);
  if (!match) return null;
  return {
    sigil: match[1] as "!" | "~",
    start: cursorPos - match[0].length,
    partial: match[2],
  };
}

/** Given cursor position in input, detect if we're in an @/# autocomplete context */
export function getAutocompleteContext(
  input: string,
  cursorPos: number,
): { sigil: "@" | "#"; query: string; start: number } | null {
  const before = input.slice(0, cursorPos);
  // Same name class as `mentionRe` in `parseCapture`, but may still be empty.
  const match = before.match(new RegExp(`([@#])(${MENTION_NAME}|)$`, "u"));
  if (!match) return null;
  return {
    sigil: match[1] as "@" | "#",
    query: match[2],
    start: cursorPos - match[0].length,
  };
}
