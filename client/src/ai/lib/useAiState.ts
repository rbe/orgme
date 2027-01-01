import { useQuery } from "@tanstack/react-query";
import { api } from "../../core/lib/api.ts";

/** Query key of `GET /api/ai/status`. Every view that shows or uses the AI shares it. */
export const AI_STATE_QUERY_KEY = ["ai", "status"] as const;

/** Whether OrgMe has an AI, and who receives what goes to it (ADR-0007 decision 9). */
export function useAiState(everyMs = 30_000) {
  return useQuery({
    queryKey: AI_STATE_QUERY_KEY,
    queryFn: api.ai.status,
    // The AI service can start or stop while OrgMe is open.
    refetchInterval: everyMs,
  });
}
