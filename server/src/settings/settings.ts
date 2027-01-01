import { getStore } from "../core/store.ts";

export interface AppSettings {
  dataDir: string;
  meName: string;
  meId: string;
  /** The assistant asks a thinking model for its thinking (default off). */
  aiThinking: boolean;
  /** The capture bar asks the AI for the type of a new entry (default off). */
  aiCaptureClassify: boolean;
  /** For each subsystem name: the assistant and `/mcp` get its tools (W-39; default off). */
  aiSubsystemTools: Record<string, boolean>;
}

const DEFAULTS: Omit<AppSettings, "dataDir"> = {
  meName: "",
  meId: "",
  aiThinking: false,
  aiCaptureClassify: false,
  aiSubsystemTools: {},
};

/** The switches of the stored JSON: only `true` values of names count; anything else is off. */
export function subsystemToolSwitches(
  raw: string | null | undefined,
): Record<string, boolean> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, on]) => on === true),
    );
  } catch {
    return {};
  }
}

export function getSettings(): AppSettings {
  const store = getStore();
  return {
    dataDir: store.getRootDir(),
    meName: store.getSetting("meName") ?? DEFAULTS.meName,
    meId: store.getSetting("meId") ?? DEFAULTS.meId,
    aiThinking: store.getSetting("aiThinking") === "true",
    aiCaptureClassify: store.getSetting("aiCaptureClassify") === "true",
    aiSubsystemTools: subsystemToolSwitches(
      store.getSetting("aiSubsystemTools"),
    ),
  };
}

export function setSetting(key: string, value: string) {
  getStore().setSetting(key, value);
}
