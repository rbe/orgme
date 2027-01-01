import type { AiState } from "../../../../shared/src/ai/aiTypes.ts";
import { api } from "../../core/lib/api.ts";

/** One provider in the settings of the AI service (`shared/openapi.json` of rbe/orgme-ai). */
interface StoredProvider {
  provider: NonNullable<AiState["provider"]>;
  baseUrl: string;
  model: string;
}

type Place = "local" | "cloud";

export interface AiServiceSettings {
  local: StoredProvider | null;
  cloud: StoredProvider | null;
  cloudApps: Record<string, boolean>;
}

interface ToolSource {
  apps: string[];
}

/** The tools in the AI service (`GET /settings/tools` of rbe/orgme-ai), as far as OrgMe reads them. */
export interface AiServiceTools {
  webFetch: ToolSource;
  braveSearch: ToolSource & { keySet: boolean };
  memory: ToolSource & { available: boolean };
  servers: (ToolSource & { name: string; tools: unknown[] | null })[];
}

/** The provider that OrgMe uses: the cloud one with the switch for OrgMe on, else the local one. */
function providerOfOrgMe(settings: AiServiceSettings) {
  const place: Place = settings.cloudApps.orgme ? "cloud" : "local";
  const stored = settings[place];
  if (!stored) throw new Error("Für OrgMe ist keine KI eingerichtet");
  return { place, stored };
}

/** A provider without its key. The service then keeps the key it has. */
function withoutKey(stored: StoredProvider | null): StoredProvider | null {
  if (!stored) return null;
  const { provider, baseUrl, model } = stored;
  return { provider, baseUrl, model };
}

/** The models that the provider of OrgMe offers now. */
export async function modelsOfOrgMe(): Promise<string[]> {
  const { place, stored } = providerOfOrgMe(await api.ai.serviceSettings());
  const { provider, baseUrl } = stored;
  const { models } = await api.ai.serviceModels({ place, provider, baseUrl });
  return models;
}

/** Stores another model for the provider of OrgMe. The rest stays as it is stored now. */
export async function chooseModelOfOrgMe(model: string): Promise<void> {
  const now = await api.ai.serviceSettings();
  const { place, stored } = providerOfOrgMe(now);
  await api.ai.saveServiceSettings({
    local: withoutKey(now.local),
    cloud: withoutKey(now.cloud),
    cloudApps: now.cloudApps,
    [place]: withoutKey({ ...stored, model }),
  });
}
