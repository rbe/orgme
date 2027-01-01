/**
 * The tools that the owner switched on in the AI service, as LangChain tools
 * of the assistant (ADR-0007 decision 5, rule 18 of rbe/orgme-contract): web
 * pages, web search, notes, and the MCP servers of the owner. The service
 * holds the keys and makes the connections.
 *
 * Each tool is named `ai_<name>`, so it never has the name of a tool of OrgMe
 * or of a subsystem. A tool with `external: true` waits for the dialog inside
 * the answer, and the model then gets the result. `/mcp` has none of these
 * tools.
 */

import { tool as langChainTool } from "@langchain/core/tools";
import { z } from "zod";
import type { Tool } from "@rbe/orgme-contract";
import type { ConfirmAction } from "../../../lib/ai-agent-client/index.ts";
import {
  aiFailureOf,
  AiServiceError,
  callToolOfAiService,
  type AiFailure,
} from "./aiService.ts";
import {
  hostsOfArguments,
  waitForOwner,
  type OwnerAnswer,
} from "./pendingActions.ts";

/** The source that the dialog gets for a tool of the AI service. */
const AI_SOURCE = "ai";

/** The one tool whose target is an address in its arguments. */
const WEB_FETCH = "web_fetch";

/** What the model reads when the call did not run. */
export const NOT_CONFIRMED: Record<
  Exclude<OwnerAnswer, "confirmed">,
  string
> = {
  cancelled:
    "Der Besitzer hat diesen Aufruf abgelehnt. Nichts wurde gesendet. Mach ohne ihn weiter.",
  expired:
    "Der Besitzer hat 10 Minuten lang nicht geantwortet. Nichts wurde gesendet. Mach ohne diesen Aufruf weiter.",
};

const FAILURE_TEXT: Partial<Record<AiFailure, string>> = {
  unreachable: "Der Server des Werkzeugs antwortet nicht.",
  "rejected-key": "Der Server des Werkzeugs lehnt den Schlüssel ab.",
  "not-found": "Der Server des Werkzeugs kennt diese Adresse nicht.",
  "rate-limited":
    "Der Server des Werkzeugs nimmt gerade keine Anfragen mehr an.",
  "provider-error": "Der Server des Werkzeugs meldet einen Fehler.",
  "not-started": "Der KI-Dienst antwortet nicht.",
};

export const TOOL_FAILED = "Das Werkzeug ist fehlgeschlagen.";

export interface AiServiceToolOptions {
  /** Shows the dialog of a call that waits. */
  onConfirm: (action: ConfirmAction) => void;
  /** Closes the dialog of a call that nobody answered in time. */
  onExpired: (action: ConfirmAction) => void;
  /** Ends each wait and each call when the owner stops the answer. */
  signal: AbortSignal;
}

/**
 * Where the arguments go. An address in the arguments of a search or of an MCP
 * server is not the target. A server without `hosts`, such as one on this
 * machine, is named at the start of its description (rule 18).
 */
function targetsOf(tool: Tool, args: Record<string, unknown>): string[] {
  return tool.name === WEB_FETCH ? hostsOfArguments(args) : (tool.hosts ?? []);
}

/** Runs one work after the other, so each dialog has its full time. */
function oneAfterTheOther() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const done = last.then(work);
    last = done.catch(() => undefined);
    return done;
  };
}

/** The dialog for one call, and what the owner said. */
async function askOwner(
  tool: Tool,
  args: Record<string, unknown>,
  { onConfirm, onExpired, signal }: AiServiceToolOptions,
): Promise<OwnerAnswer> {
  let shown: ConfirmAction | null = null;
  const answer = await waitForOwner(
    {
      subsystem: AI_SOURCE,
      tool: aiServiceToolName(tool),
      description: tool.description,
      args,
      hosts: targetsOf(tool, args),
    },
    {
      onConfirm: (action) => {
        shown = action;
        onConfirm(action);
      },
      signal,
    },
  );
  if (answer === "expired" && shown) onExpired(shown);
  return answer;
}

/** The reason for the log. The text of any other error can quote an answer. */
function causeOf(err: unknown): string {
  return err instanceof AiServiceError ? err.message : (err as Error).name;
}

async function resultOf(
  tool: Tool,
  args: Record<string, unknown>,
  signal: AbortSignal,
): Promise<string> {
  try {
    const { text, failed } = await callToolOfAiService(tool, args, {
      confirmed: tool.external,
      signal,
    });
    return failed ? `${TOOL_FAILED} ${text}` : text;
  } catch (err) {
    if (signal.aborted) throw err;
    const failure = aiFailureOf(err);
    console.error(`[ai-tools] ${tool.name} failed: ${causeOf(err)}`);
    return FAILURE_TEXT[failure] ?? TOOL_FAILED;
  }
}

/**
 * The schema goes to the model as the service sends it. OrgMe checks only that
 * the arguments are an object, because the tool checks them itself, and the
 * checker of LangChain throws at some patterns that an MCP server may use. zod
 * keeps an `id` in a register of its own, so it stays away.
 */
function schemaForModel({ input }: Tool) {
  const { id: _id, ...schema } = input;
  return z.looseObject({}).meta(schema);
}

/** The name of a tool of the AI service in the assistant. */
export function aiServiceToolName(tool: Tool): string {
  return `${AI_SOURCE}_${tool.name}`;
}

/**
 * Where the tools come from: `web`, `brave`, `memory`, or the name of an MCP
 * server. It is the first part of the name of each tool, and no server has the
 * name of a built-in source.
 */
export function sourcesOf(tools: readonly Tool[]): string[] {
  return [...new Set(tools.map(({ name }) => name.split("_")[0]!))];
}

/** One LangChain tool for each tool of the list. */
export function createAiServiceTools(
  tools: readonly Tool[],
  options: AiServiceToolOptions,
) {
  const inTurn = oneAfterTheOther();
  return tools.map((tool) =>
    langChainTool(
      async (input: unknown) => {
        const args = (input ?? {}) as Record<string, unknown>;
        if (tool.external) {
          const answer = await inTurn(() => askOwner(tool, args, options));
          if (answer !== "confirmed") return NOT_CONFIRMED[answer];
        }
        return resultOf(tool, args, options.signal);
      },
      {
        name: aiServiceToolName(tool),
        description: tool.description,
        schema: schemaForModel(tool),
      },
    ),
  );
}
