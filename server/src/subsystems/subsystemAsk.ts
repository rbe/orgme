/**
 * One question of the OrgMe server to every listed subsystem whose
 * `GET /health` has the flag of that question (rules 13, 14, and 19 of
 * rbe/orgme-contract), with its token.
 *
 * A subsystem that does not answer has not started; it gives no rows and no
 * problem. A subsystem that has the flag and then answers outside the
 * contract gives a problem with a German text for the owner.
 */

import type { SubsystemSearchProblem } from "../../../shared/src/subsystems/subsystemTypes.ts";
import type { ListedSubsystem } from "./subsystemList.ts";
import { announces, type Caller, callerOf } from "./subsystemCaller.ts";

/** How long OrgMe waits for one answer of a subsystem. */
const ASK_TIMEOUT_MS = 5000;

export interface SubsystemQuestion<Row> {
  flag: "search" | "timeline" | "persons";
  /** The route of the contract, such as `/search`. */
  route: string;
  /** The query, such as `q=Garten`. */
  query: string;
  /** The rows of a body, or `null` when the body is not the shape of the contract. */
  rowsOfBody: (subsystem: string, body: unknown) => Row[] | null;
}

/** The rows of all subsystems in the order of the list, and the problems. */
export interface SubsystemAnswers<Row> {
  rows: Row[];
  problems: SubsystemSearchProblem[];
}

const NONE = { rows: [], problems: [] };

/**
 * True when `href` stays below the mount place of the UI package: no
 * scheme, no leading slash, and no `..` segment.
 */
export function isRelativeHref(href: string): boolean {
  if (href === "" || href.startsWith("/") || href.startsWith("\\"))
    return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return false;
  const pathPart = href.split(/[?#]/)[0];
  return !pathPart.split("/").includes("..");
}

async function rowsOrProblem<Row>(
  name: string,
  caller: Caller,
  { route, query, rowsOfBody }: SubsystemQuestion<Row>,
): Promise<Row[] | string> {
  const answer = await fetch(`${caller.base}${route}?${query}`, caller.init);
  if (answer.status !== 200) {
    await answer.body?.cancel();
    return `GET ${route} antwortet mit Status ${answer.status}.`;
  }
  const rows = rowsOfBody(name, await answer.json().catch(() => null));
  return rows ?? `GET ${route} antwortet nicht im Format des Vertrags.`;
}

/** The answer of one subsystem. Never throws. */
async function askSubsystem<Row>(
  dataRoot: string,
  entry: ListedSubsystem,
  question: SubsystemQuestion<Row>,
): Promise<SubsystemAnswers<Row>> {
  const problem = (detail: string) => ({
    rows: [],
    problems: [{ subsystem: entry.name, detail }],
  });
  let caller: Caller | null;
  try {
    caller = callerOf(dataRoot, entry, ASK_TIMEOUT_MS);
  } catch (e) {
    return problem((e as Error).message);
  }
  if (caller === null) return NONE;
  try {
    if (!(await announces(caller, question.flag))) return NONE;
  } catch {
    // No answer on the address: the subsystem has not started.
    return NONE;
  }
  try {
    const answer = await rowsOrProblem(entry.name, caller, question);
    return typeof answer === "string"
      ? problem(answer)
      : { rows: answer, problems: [] };
  } catch {
    return problem(`GET ${question.route} antwortet nicht.`);
  }
}

/** Asks all listed subsystems at the same time. */
export async function askSubsystems<Row>(
  dataRoot: string,
  list: readonly ListedSubsystem[],
  question: SubsystemQuestion<Row>,
): Promise<SubsystemAnswers<Row>> {
  const answers = await Promise.all(
    list.map((entry) => askSubsystem(dataRoot, entry, question)),
  );
  return {
    rows: answers.flatMap(({ rows }) => rows),
    problems: answers.flatMap(({ problems }) => problems),
  };
}
