import { Router } from "express";
import { getStore } from "../core/store.ts";
import { getSettings, setSetting } from "./settings.ts";
import { isSubsystemName } from "../subsystems/subsystemList.ts";
import type { MCPServerConfig } from "../../../shared/src/kernel/types.ts";
import { rebuildIndex } from "../journal/indexer.ts";
import { updateEntityFile, writeEntityFile } from "../journal/markdown.ts";
import { v4 as uuidv4 } from "uuid";
import fs from "fs";
import path from "path";

export const settingsRouter = Router();

/**
 * The problem of a body value `aiSubsystemTools` in German, or `null`: an
 * object whose keys are subsystem names of the contract and whose values are
 * booleans (W-39).
 */
export function subsystemToolSwitchProblem(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return "aiSubsystemTools muss ein Objekt aus Subsystem-Namen und Schaltern sein";
  for (const [name, on] of Object.entries(value)) {
    if (!isSubsystemName(name))
      return `aiSubsystemTools: „${name}“ ist kein bekanntes Subsystem`;
    if (typeof on !== "boolean")
      return `aiSubsystemTools: der Schalter von „${name}“ muss true oder false sein`;
  }
  return null;
}

function clientSafeSettings() {
  const s = getSettings();
  return {
    dataDir: s.dataDir,
    meName: s.meName,
    meId: s.meId,
    aiThinking: s.aiThinking,
    aiCaptureClassify: s.aiCaptureClassify,
    aiSubsystemTools: s.aiSubsystemTools,
    // env values (MCP API keys) masked — keys preserved so UI can show which are set
    mcpServers: s.mcpServers.map((srv) => ({
      ...srv,
      env: srv.env
        ? Object.fromEntries(Object.keys(srv.env).map((k) => [k, "****"]))
        : undefined,
    })),
  };
}

settingsRouter.get("/", (_req, res) => {
  res.json(clientSafeSettings());
});

settingsRouter.post("/", (req, res) => {
  const {
    meName,
    aiThinking,
    aiCaptureClassify,
    aiSubsystemTools,
    mcpServers,
  } = req.body as {
    meName?: string;
    aiThinking?: boolean;
    aiCaptureClassify?: boolean;
    aiSubsystemTools?: unknown;
    mcpServers?: unknown[];
  };
  if (aiSubsystemTools !== undefined) {
    const problem = subsystemToolSwitchProblem(aiSubsystemTools);
    if (problem) return res.status(400).json({ error: problem });
  }
  const current = getSettings();

  if (meName?.trim()) {
    let meId = current.meId;
    if (!meId) {
      meId = uuidv4();
      setSetting("meId", meId);
    }
    setSetting("meName", meName.trim());

    // The @me entity file. The client sends `meName` with every save, and
    // this used to regenerate the file each time — body, colour and every
    // other key gone, `created` reset (ORGME-MARKDOWN-ROUNDTRIP). Now a
    // missing file is created, a rename is merged in, and an unchanged name
    // leaves the file alone.
    const settings = getSettings();
    const entityPath = path.join(settings.dataDir, "entities", `${meId}.md`);
    if (!fs.existsSync(entityPath)) {
      writeEntityFile(entityPath, {
        id: meId,
        type: "person",
        name: meName.trim(),
        created: new Date().toISOString(),
      });
      rebuildIndex(settings.dataDir);
    } else if (meName.trim() !== current.meName) {
      updateEntityFile(entityPath, { name: meName.trim() });
      rebuildIndex(settings.dataDir);
    }
  }

  if (aiThinking !== undefined) setSetting("aiThinking", String(aiThinking));
  if (aiCaptureClassify !== undefined)
    setSetting("aiCaptureClassify", String(aiCaptureClassify === true));
  if (aiSubsystemTools !== undefined)
    setSetting("aiSubsystemTools", JSON.stringify(aiSubsystemTools));
  if (mcpServers !== undefined) {
    // Merge incoming mcpServers with existing ones, preserving real env values
    // when the client sends back masked "****" placeholders.
    const existing = getSettings().mcpServers;
    const merged = (mcpServers as MCPServerConfig[]).map((incoming) => {
      const prev = existing.find(
        (e) =>
          e.name === incoming.name ||
          (e.presetId && e.presetId === incoming.presetId),
      );
      if (!prev?.env || !incoming.env) return incoming;
      // Keep existing secret if the incoming value is masked or blank
      const env = { ...prev.env };
      for (const [k, v] of Object.entries(incoming.env)) {
        if (v && v !== "****") env[k] = v;
      }
      return { ...incoming, env };
    });
    setSetting("mcpServers", JSON.stringify(merged));
  }

  getStore().save();
  res.json(clientSafeSettings());
});
