import { useQuery } from "@tanstack/react-query";
import { api } from "../../core/lib/api.ts";

/** Query key of `GET /api/subsystems`. The sidebar and the status page share it. */
export const SUBSYSTEMS_QUERY_KEY = ["subsystems"] as const;

/** The listed subsystems with their state, as the OrgMe server reports it (ADR-0025 decision 9). */
export function useSubsystems() {
  return useQuery({
    queryKey: SUBSYSTEMS_QUERY_KEY,
    queryFn: api.subsystems.list,
    // A subsystem can start or stop while OrgMe is open.
    refetchInterval: 30_000,
  });
}
