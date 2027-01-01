import { useQuery } from "@tanstack/react-query";
import { api } from "../../core/lib/api.ts";
import type { AssistantTools } from "./aiReceiver.ts";
import type { AiServiceTools } from "./aiServiceSettings.ts";

function toolsOfOrgMe({
  webFetch,
  braveSearch,
  memory,
  servers,
}: AiServiceTools): AssistantTools {
  const isOn = ({ apps }: { apps: string[] }) => apps.includes("orgme");
  return {
    webFetch: isOn(webFetch),
    braveSearch: isOn(braveSearch) && braveSearch.keySet,
    memory: isOn(memory) && memory.available,
    servers: servers
      .filter((server) => isOn(server) && !!server.tools?.length)
      .map(({ name }) => name),
  };
}

/**
 * Which tools of the AI service the assistant has (ADR-0007 decision 5), or
 * null while the list loads. `ready` says that OrgMe has an AI: without one,
 * nothing goes to a tool.
 */
export function useAssistantTools(ready: boolean): AssistantTools | null {
  const { data, isError } = useQuery({
    queryKey: ["ai-service-tools"],
    queryFn: async () => toolsOfOrgMe(await api.ai.serviceTools()),
    enabled: ready,
    retry: false,
    // The owner can change the tools on the page of the service at any time.
    staleTime: 0,
  });
  return data ?? (isError ? "unknown" : null);
}
