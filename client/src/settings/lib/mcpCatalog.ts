import type { MCPServerConfig } from "../../core/lib/api.ts";
import type { Language } from "../../core/lib/language.ts";

type ByLanguage = Readonly<Record<Language, string>>;

export interface McpEnvKey {
  key: string;
  label: ByLanguage;
  placeholder: string;
  required: boolean;
}

export interface McpPreset {
  id: string;
  name: string;
  description: ByLanguage;
  icon: string;
  command: string;
  /** Use "<PATH>" as a sentinel for the user-configurable path field */
  args: string[];
  envKeys?: McpEnvKey[];
  hasPath?: boolean;
}

export const MCP_CATALOG: readonly McpPreset[] = [
  {
    id: "filesystem",
    name: "Filesystem",
    icon: "📁",
    description: {
      de: "Lokale Dateien und Verzeichnisse lesen und schreiben",
      en: "Read and write local files and folders",
    },
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-filesystem", "<PATH>"],
    hasPath: true,
  },
  {
    id: "fetch",
    name: "Web Fetch",
    icon: "🌐",
    description: {
      de: "Inhalte von Webseiten abrufen und extrahieren",
      en: "Fetch and extract the content of web pages",
    },
    command: "npx",
    args: ["-y", "@kazuph/mcp-fetch"],
  },
  {
    id: "brave-search",
    name: "Brave Search",
    icon: "🔍",
    description: {
      de: "Websuche über die Brave Search API",
      en: "Search the web with the Brave Search API",
    },
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-brave-search"],
    envKeys: [
      {
        key: "BRAVE_API_KEY",
        label: { de: "Brave-API-Schlüssel", en: "Brave API key" },
        placeholder: "BSA...",
        required: true,
      },
    ],
  },
  {
    id: "github",
    name: "GitHub",
    icon: "🐙",
    description: {
      de: "Repos, Issues, Pull Requests und Code durchsuchen",
      en: "Search repositories, issues, pull requests, and code",
    },
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-github"],
    envKeys: [
      {
        key: "GITHUB_PERSONAL_ACCESS_TOKEN",
        label: {
          de: "Persönliches Zugriffstoken",
          en: "Personal access token",
        },
        placeholder: "ghp_...",
        required: true,
      },
    ],
  },
  {
    id: "memory",
    name: "Memory",
    icon: "🧠",
    description: {
      de: "Ein Wissensgraph, der von Sitzung zu Sitzung erhalten bleibt",
      en: "A knowledge graph that lasts from one session to the next",
    },
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-memory"],
  },
  {
    id: "slack",
    name: "Slack",
    icon: "💬",
    description: {
      de: "Slack-Kanäle und Nachrichten lesen und durchsuchen",
      en: "Read and search Slack channels and messages",
    },
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-slack"],
    envKeys: [
      {
        key: "SLACK_BOT_TOKEN",
        label: { de: "Bot-Token", en: "Bot token" },
        placeholder: "xoxb-...",
        required: true,
      },
      {
        key: "SLACK_TEAM_ID",
        label: { de: "Team-ID", en: "Team ID" },
        placeholder: "T...",
        required: true,
      },
    ],
  },
  {
    id: "puppeteer",
    name: "Browser",
    icon: "🌍",
    description: {
      de: "Einen Browser steuern: Seiten öffnen, Screenshots aufnehmen, Formulare ausfüllen",
      en: "Control a browser: open pages, take screenshots, fill in forms",
    },
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-puppeteer"],
  },
  {
    id: "sequential-thinking",
    name: "Sequential Thinking",
    icon: "🧩",
    description: {
      de: "Strukturiertes Schritt-für-Schritt-Werkzeug für komplexe Probleme",
      en: "A tool that solves complex problems step by step",
    },
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-sequential-thinking"],
  },
  {
    id: "google-maps",
    name: "Google Maps",
    icon: "🗺️",
    description: {
      de: "Orte suchen, Wegbeschreibungen und Standortdaten abrufen",
      en: "Search places, and get directions and location data",
    },
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-google-maps"],
    envKeys: [
      {
        key: "GOOGLE_MAPS_API_KEY",
        label: { de: "Google Maps-API-Schlüssel", en: "Google Maps API key" },
        placeholder: "AIza...",
        required: true,
      },
    ],
  },
];

export function newPresetServer(preset: McpPreset): MCPServerConfig {
  return {
    presetId: preset.id,
    name: preset.name,
    transport: "stdio",
    command: preset.command,
    args: preset.args.filter((a) => a !== "<PATH>"),
    env: {},
    enabled: true,
  };
}

/** The path that the owner typed for a preset with a path field. */
export function presetPath(server: MCPServerConfig): string {
  return (
    (server.args ?? []).find(
      (a) =>
        !a.startsWith("-") && a !== "y" && !a.includes("modelcontextprotocol"),
    ) ?? ""
  );
}

/** Whether a server has every value that it needs to start. */
export function isCompleteServer(server: MCPServerConfig): boolean {
  const preset = MCP_CATALOG.find(({ id }) => id === server.presetId);
  if (preset)
    return (
      (!preset.hasPath || presetPath(server).trim() !== "") &&
      (preset.envKeys ?? []).every(
        ({ key, required }) => !required || server.env?.[key]?.trim(),
      )
    );
  const target = server.transport === "stdio" ? server.command : server.url;
  return server.name.trim() !== "" && (target ?? "").trim() !== "";
}

/** The server with `path` as its last argument. */
export function withPresetPath(
  preset: McpPreset,
  server: MCPServerConfig,
  path: string,
): MCPServerConfig {
  return {
    ...server,
    args: [...preset.args.filter((a) => a !== "<PATH>"), path],
  };
}
