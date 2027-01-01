import { useQuery } from "@tanstack/react-query";
import { api } from "../../core/lib/api.ts";
import type { AssistantTools } from "./aiReceiver.ts";

export const AI_TOOLS_QUERY_KEY = ["ai", "tools"] as const;

/**
 * Which tools of the AI service the assistant has (ADR-0007 decision 5), or
 * null while the list loads. `ready` says that OrgMe has an AI: without one,
 * nothing goes to a tool.
 */
export function useAssistantTools(
  ready: boolean,
  everyMs = 30_000,
): AssistantTools | null {
  const { data, isError } = useQuery({
    queryKey: AI_TOOLS_QUERY_KEY,
    queryFn: async () => (await api.ai.tools()).sources ?? "unknown",
    enabled: ready,
    retry: false,
    // The owner can change the tools on the page of the service at any time.
    staleTime: 0,
    refetchInterval: everyMs,
    meta: { errorHandledLocally: true },
  });
  return isError ? "unknown" : (data ?? null);
}
