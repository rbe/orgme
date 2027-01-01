/**
 * The tools of the subsystems (rbe/orgme-contract ADR-0001 rule 17, ADR-0025
 * decision 10, W-39): OrgMe asks `GET /tools` of each listed subsystem whose
 * switch is on in Einstellungen and whose `GET /health` says `"tools": true`,
 * and calls a tool with the token of that subsystem.
 *
 * A subsystem that does not answer has not started; it gives no tools. A
 * subsystem that announces tools and answers outside the contract gives no
 * tools either, and the OrgMe server writes one log line that names it.
 */

import {
  TOOLS_PATH,
  type Tool,
  toolListProblems,
  toolRequest,
} from "@rbe/orgme-contract";
import { type ListedSubsystem, readSubsystemList } from "./subsystemList.ts";
import { announces, type Caller, callerOf } from "./subsystemCaller.ts";

/** How long OrgMe waits for `GET /health` and `GET /tools` of one subsystem. */
export const TOOLS_TIMEOUT_MS = 3000;

/** How long OrgMe waits for the answer of one tool call. */
export const TOOL_CALL_TIMEOUT_MS = 30000;

/** The most characters of a tool answer that OrgMe passes on. */
export const MAX_TOOL_ANSWER_CHARS = 20000;

/** One tool of one listed subsystem. */
export interface SubsystemTool {
  entry: ListedSubsystem;
  tool: Tool;
}

/** The answer of one tool call: the HTTP status and the text of the body. */
export interface ToolAnswer {
  status: number;
  text: string;
}

/** The answer of `GET /tools`: the tools, a problem text, or nothing when the subsystem has not started or has no tools. */
type ToolsAnswer =
  | { kind: "tools"; tools: Tool[] }
  | { kind: "problem"; detail: string }
  | { kind: "none" };

const NONE: ToolsAnswer = { kind: "none" };

function problem(detail: string): ToolsAnswer {
  return { kind: "problem", detail };
}

async function toolsAnswer(caller: Caller): Promise<ToolsAnswer> {
  const answer = await fetch(`${caller.base}${TOOLS_PATH}`, caller.init);
  if (answer.status !== 200) {
    await answer.body?.cancel();
    return problem(`GET /tools answers status ${answer.status}`);
  }
  const body: unknown = await answer.json().catch(() => null);
  const problems = toolListProblems(body);
  if (problems.length > 0) return problem(problems.join("; "));
  return { kind: "tools", tools: (body as { tools: Tool[] }).tools };
}

/** The tools of one subsystem. Never throws. */
export async function toolsOfSubsystem(
  dataRoot: string,
  entry: ListedSubsystem,
  timeoutMs = TOOLS_TIMEOUT_MS,
): Promise<ToolsAnswer> {
  let caller: Caller | null;
  try {
    caller = callerOf(dataRoot, entry, timeoutMs);
  } catch (e) {
    return problem((e as Error).message);
  }
  if (caller === null) return NONE;
  try {
    if (!(await announces(caller, "tools"))) return NONE;
  } catch {
    // No answer on the address: the subsystem has not started.
    return NONE;
  }
  try {
    return await toolsAnswer(caller);
  } catch {
    return problem("GET /tools does not answer");
  }
}

/**
 * The tools of each listed subsystem whose switch is on, asked at the same
 * time, in the order of the list. A subsystem that answers outside the
 * contract is named in one log line and gives no tools.
 */
export async function enabledSubsystemTools(
  dataRoot: string,
  switches: Readonly<Record<string, boolean>>,
  timeoutMs = TOOLS_TIMEOUT_MS,
): Promise<SubsystemTool[]> {
  let list: ListedSubsystem[];
  try {
    list = readSubsystemList(dataRoot).filter((e) => switches[e.name] === true);
  } catch (e) {
    console.error(`[subsystem-tools] ${(e as Error).message}`);
    return [];
  }
  const answers = await Promise.all(
    list.map((entry) => toolsOfSubsystem(dataRoot, entry, timeoutMs)),
  );
  return answers.flatMap((answer, i) => {
    if (answer.kind === "problem")
      console.error(
        `[subsystem-tools] ${list[i].name} gives no tools: ${answer.detail}`,
      );
    if (answer.kind !== "tools") return [];
    return answer.tools.map((tool) => ({ entry: list[i], tool }));
  });
}

/** The text of an error body of rule 3, or `null`. */
function errorText(text: string): string | null {
  try {
    const body: unknown = JSON.parse(text);
    const error = (body as { error?: unknown } | null)?.error;
    return typeof error === "string" && error !== "" ? error : null;
  } catch {
    return null;
  }
}

function shortened(text: string): string {
  return text.length > MAX_TOOL_ANSWER_CHARS
    ? `${text.slice(0, MAX_TOOL_ANSWER_CHARS)} [gekürzt]`
    : text;
}

/** The text of an answer: the body, „Erledigt.“ for an empty one, or for a status outside 200 to 299 a German line with the error text of the subsystem. */
function answerText(name: string, status: number, text: string): string {
  if (status < 300) return text === "" ? "Erledigt." : shortened(text);
  const error = errorText(text);
  return error === null
    ? `${name} antwortet mit Status ${status}.`
    : `${name} antwortet mit Status ${status}: ${shortened(error)}`;
}

/**
 * Calls one tool with the arguments of the model (rule 17): the request of
 * `toolRequest`, the pinned certificate, and the token. Answers a German line
 * when the subsystem has not started or does not answer. Never throws.
 */
export async function callSubsystemTool(
  dataRoot: string,
  { entry, tool }: SubsystemTool,
  args: Record<string, unknown>,
  timeoutMs = TOOL_CALL_TIMEOUT_MS,
): Promise<ToolAnswer> {
  let caller: Caller | null;
  let request: ReturnType<typeof toolRequest>;
  try {
    request = toolRequest(tool, args);
    caller = callerOf(dataRoot, entry, timeoutMs);
  } catch (e) {
    return { status: 400, text: (e as Error).message };
  }
  if (caller === null)
    return { status: 502, text: `${entry.name} ist nicht gestartet.` };
  const headers = new Headers(caller.init.headers);
  if (request.body !== undefined)
    headers.set("content-type", "application/json");
  try {
    const answer = await fetch(`${caller.base}${request.path}`, {
      ...caller.init,
      method: request.method,
      headers,
      body:
        request.body === undefined ? undefined : JSON.stringify(request.body),
    });
    const text = await answer.text();
    return {
      status: answer.status,
      text: answerText(entry.name, answer.status, text),
    };
  } catch {
    return { status: 502, text: `${entry.name} antwortet nicht.` };
  }
}
