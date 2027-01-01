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
  mcp: "Der Assistent kann diese Daten an deine MCP-Server weitergeben: {names}.",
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
    mcp: "The assistant can pass this data on to your MCP servers: {names}.",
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

/** The enabled MCP servers of the settings: a model may pass tool results on to them. Null when none is enabled. */
export function assistantMcpLine(
  servers: readonly { name: string; enabled: boolean }[],
  language: Language,
): string | null {
  const names = servers.filter((s) => s.enabled).map((s) => s.name);
  if (names.length === 0) return null;
  return translator(RECEIVER_TEXTS, language)("mcp", {
    names: names.join(", "),
  });
}
