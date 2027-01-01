import type { AiState } from "../../../../shared/src/ai/aiTypes.ts";
import {
  translator,
  type Language,
  type Texts,
} from "../../core/lib/language.ts";

type Receiver = Pick<AiState, "provider" | "host" | "external">;

const DE = {
  // Each provider is the object of „an …“.
  anthropic: "Anthropic",
  ollama: "Ollama",
  "openai-compat": "den OpenAI-kompatiblen Server",
  unknownProvider: "den KI-Anbieter",
  external: "außerhalb dieses Rechners",
  "not-set-up":
    "Für OrgMe ist keine KI eingerichtet. OrgMe funktioniert vollständig ohne KI. Einrichten unter Einstellungen → KI-Einstellungen: eine lokale KI, oder eine Cloud-KI mit dem Schalter für OrgMe.",
  failed:
    "Der KI-Dienst läuft, aber er meldet einen Fehler. OrgMe funktioniert vollständig ohne KI. Der Grund steht im Server-Log.",
  "not-started":
    "Der KI-Dienst antwortet nicht. OrgMe funktioniert vollständig ohne KI. „make run“ startet den Dienst zusammen mit OrgMe. Dafür muss sein Image da sein: im Repository rbe/orgme-ai mit „make build“ bauen.",
  notes: "Notizen",
  tasks: "Aufgaben",
  events: "Terminen",
  questionsGoTo: "Fragen gehen mit Daten aus {sources} an {receiver}.",
  notOn:
    "Noch nicht eingeschaltet: {names}. Einschalten unter Einstellungen → KI-Assistent.",
  webFetch: "Webseite lesen",
  memory: "Gedächtnis",
  tools:
    "Weitere Werkzeuge, denen der Assistent diese Daten geben kann: {names}.",
  toolsAsk: "Bevor etwas ins Internet oder an einen MCP-Server geht, fragt er.",
  toolsUnknown:
    "Die Liste der weiteren Werkzeuge aus den KI-Einstellungen wurde nicht geladen. Der Assistent kann sie trotzdem haben.",
};

export const RECEIVER_TEXTS: Texts<keyof typeof DE> = {
  de: DE,
  en: {
    anthropic: "Anthropic",
    ollama: "Ollama",
    "openai-compat": "the OpenAI-compatible server",
    unknownProvider: "the AI provider",
    external: "outside this computer",
    "not-set-up":
      "No AI is set up for OrgMe. OrgMe works fully without AI. Set one up under Settings → AI settings: a local AI, or a cloud AI with the switch for OrgMe.",
    failed:
      "The AI service runs, but it reports an error. OrgMe works fully without AI. The reason is in the server log.",
    "not-started":
      "The AI service does not answer. OrgMe works fully without AI. “make run” starts the service together with OrgMe. This needs its image: build it in the repository rbe/orgme-ai with “make build”.",
    notes: "notes",
    tasks: "tasks",
    events: "events",
    questionsGoTo: "Questions go with data from {sources} to {receiver}.",
    notOn: "Not turned on yet: {names}. Turn on under Settings → AI assistant.",
    webFetch: "Read web page",
    memory: "Memory",
    tools: "More tools that the assistant can give this data to: {names}.",
    toolsAsk:
      "It asks before anything goes to the internet or to an MCP server.",
    toolsUnknown:
      "The list of the other tools from the AI settings did not load. The assistant can still have them.",
  },
};

const PROVIDERS = ["anthropic", "ollama", "openai-compat"] as const;

/**
 * „Ollama (localhost:11434)“: who receives what the user sends to the AI. A
 * host outside this machine is named as such (ADR-0007 decision 6).
 */
export function aiReceiver(
  { provider, host, external }: Receiver,
  language: Language,
): string {
  const t = translator(RECEIVER_TEXTS, language);
  const name = PROVIDERS.find((p) => p === provider) ?? "unknownProvider";
  return `${t(name)} (${host}${external ? `, ${t("external")}` : ""})`;
}

/** Why OrgMe has no AI, and how to get one. Null when OrgMe has an AI. */
export function noAiText(
  { state }: Pick<AiState, "state">,
  language: Language,
): string | null {
  return state === "ready" ? null : translator(RECEIVER_TEXTS, language)(state);
}

/** „a, b und c“. */
export function nameList(items: readonly string[], language: Language): string {
  return new Intl.ListFormat(language, { type: "conjunction" }).format(items);
}

/**
 * „Fragen gehen mit Daten aus … an Ollama (localhost:11434).“ Names the
 * receiver before the first question. `subsystems` are those whose tools the
 * assistant has.
 */
export function assistantReceiverLine(
  receiver: Receiver,
  subsystems: readonly string[],
  language: Language,
): string {
  const t = translator(RECEIVER_TEXTS, language);
  const own = (["notes", "tasks", "events"] as const).map((key) => t(key));
  return t("questionsGoTo", {
    sources: nameList([...own, ...subsystems], language),
    receiver: aiReceiver(receiver, language),
  });
}

/** The subsystems that the assistant could use, and where to turn them on. Null when there is none. */
export function assistantOffLine(
  subsystems: readonly string[],
  language: Language,
): string | null {
  if (subsystems.length === 0) return null;
  const names = nameList(subsystems, language);
  return translator(RECEIVER_TEXTS, language)("notOn", { names });
}

/** Where the tools of the AI service come from, or `unknown` when the list did not load. */
export type AssistantTools = "unknown" | string[];

/** The names of the built-in sources as the page KI-Einstellungen shows them. An MCP server has its own name. */
function toolSourceName(source: string, language: Language): string {
  const t = translator(RECEIVER_TEXTS, language);
  if (source === "web") return t("webFetch");
  if (source === "brave") return "Brave Search";
  return source === "memory" ? t("memory") : source;
}

/**
 * The tools of the AI service that the assistant has: the model can pass data
 * on to them (ADR-0007 decision 6). Null when there is none.
 */
export function assistantToolsLine(
  tools: AssistantTools,
  language: Language,
): string | null {
  const t = translator(RECEIVER_TEXTS, language);
  if (tools === "unknown") return t("toolsUnknown");
  if (tools.length === 0) return null;
  const names = tools.map((source) => toolSourceName(source, language));
  const line = t("tools", { names: nameList(names, language) });
  const asks = tools.some((source) => source !== "memory");
  return asks ? `${line} ${t("toolsAsk")}` : line;
}
