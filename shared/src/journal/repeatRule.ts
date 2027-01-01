/**
 * The repeat rule of a task (ADR-2027-01-01-6ey): `1m` is every month, `2w`
 * every two weeks. `1m@31` also names the wanted day of the month, for a
 * deadline that stands on the last day of a shorter month.
 */

import { addDaysToKey, diffDaysBetweenKeys } from "../kernel/dateKey.ts";

export type RepeatUnit = "d" | "w" | "m" | "y";

interface RepeatRule {
  count: number;
  unit: RepeatUnit;
  /** The wanted day of the month, 29 to 31. */
  monthDay?: number;
}

const REPEAT_RE = /^([1-9]\d?)(?:([dw])|([my])(?:@(29|30|31))?)$/;

/** The rule in `value`, or `null` when it is none. */
export function readRepeatRule(value: unknown): RepeatRule | null {
  const match = typeof value === "string" ? REPEAT_RE.exec(value) : null;
  if (!match) return null;
  return {
    count: Number(match[1]),
    unit: (match[2] ?? match[3]) as RepeatUnit,
    monthDay: match[4] ? Number(match[4]) : undefined,
  };
}

/** True for a rule in the exact form that a day file holds. */
export function isRepeatRule(value: unknown): value is string {
  return readRepeatRule(value) !== null;
}

/** `rule` without the wanted day of the month, as a person chooses it. */
export function plainRepeatRule(rule: string): string {
  return rule.replace(/@\d+$/, "");
}

function daysOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** `deadline` moved by `months`, on `day` or on the last day of a shorter month. */
function addMonths(deadline: string, months: number, day: number): string {
  const monthIndex =
    Number(deadline.slice(0, 4)) * 12 +
    (Number(deadline.slice(5, 7)) - 1) +
    months;
  const year = Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(Math.min(day, daysOfMonth(year, month)))}`;
}

/** The deadline after `deadline`, with the rule that the next task keeps. */
export function nextDeadline(
  deadline: string,
  rule: string,
): { deadline: string; repeat: string } | null {
  const parsed = readRepeatRule(rule);
  if (!parsed) return null;
  const { count, unit } = parsed;
  if (unit === "d" || unit === "w") {
    const days = unit === "w" ? count * 7 : count;
    return { deadline: addDaysToKey(deadline, days), repeat: rule };
  }
  const day = parsed.monthDay ?? Number(deadline.slice(8, 10));
  return {
    deadline: addMonths(deadline, unit === "y" ? count * 12 : count, day),
    repeat: day > 28 ? `${count}${unit}@${day}` : rule,
  };
}

/** `date` moved by as many days as `to` is after `from`. */
export function moveWithDeadline(
  date: string,
  from: string,
  to: string,
): string {
  return addDaysToKey(date, diffDaysBetweenKeys(from, to));
}

// ─── Input ────────────────────────────────────────────────────────────────────

const RULE_WORDS: Record<string, string> = {
  daily: "1d",
  weekly: "1w",
  monthly: "1m",
  quarterly: "3m",
  yearly: "1y",
  täglich: "1d",
  wöchentlich: "1w",
  monatlich: "1m",
  vierteljährlich: "3m",
  halbjährlich: "6m",
  jährlich: "1y",
};

/** The rule of a `!` marker without its `!`: `monthly`, `monatlich`, `2w`. */
export function repeatRuleOfMarker(marker: string): string | null {
  const word = marker.toLowerCase();
  if (Object.hasOwn(RULE_WORDS, word)) return RULE_WORDS[word];
  return /^[1-9]\d?[dwmy]$/.test(word) ? word : null;
}

/** One unit in a phrase, with the months or days that it stands for. */
const PHRASE_UNITS: readonly (readonly [
  word: RegExp,
  factor: number,
  unit: RepeatUnit,
])[] = [
  [/^(days?|tage?)$/, 1, "d"],
  [/^(weeks?|wochen?)$/, 1, "w"],
  [/^(months?|monate?)$/, 1, "m"],
  [/^(quarters?|quartale?)$/, 3, "m"],
  [/^(years?|jahre?)$/, 1, "y"],
];

const UNIT_WORDS =
  "days?|weeks?|months?|quarters?|years?|tage?|wochen?|monate?|quartale?|jahre?";
const PHRASE = `(?:every|each|jeden|jede|jedes|alle)\\s+(?:([1-9]\\d?)\\s+)?(${UNIT_WORDS})`;
const PHRASE_AT_START = new RegExp(`^${PHRASE}(?=[\\s,:])`, "i");
const PHRASE_AT_END = new RegExp(`(?:^|\\s)${PHRASE}[.!]?$`, "i");
/** What can stand before the text of a task: `- [ ]`, `[ ]`, `todo:`. */
const TASK_MARKER_RE = /^(?:[-*]?\s*\[\s*\]|todo:)\s*/i;

/**
 * The rule of a phrase such as "every month" or "alle 2 Wochen" at the start
 * or at the end of a text of one line. Inside a text it is prose: "we talk
 * every week about the garden" is no task.
 */
export function repeatRuleOfPhrase(input: string): string | null {
  const text = input.trim().replace(TASK_MARKER_RE, "");
  if (text.includes("\n")) return null;
  const match = PHRASE_AT_END.exec(text) ?? PHRASE_AT_START.exec(text);
  if (!match) return null;
  const word = match[2].toLowerCase();
  const unit = PHRASE_UNITS.find(([names]) => names.test(word));
  if (!unit) return null;
  const count = Number(match[1] ?? 1) * unit[1];
  return count > 99 ? null : `${count}${unit[2]}`;
}
