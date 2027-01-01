import type { AiStatus } from "@rbe/orgme-contract";

/**
 * `GET /api/ai/status`: which AI OrgMe has (rule 18 of rbe/orgme-contract).
 * - `ready`: the AI service runs, and an AI is set for OrgMe.
 * - `not-set-up`: the service runs, and the owner has set no AI for OrgMe.
 * - `not-started`: the service does not run.
 * - `failed`: the service runs, but it does not tell its state.
 * In each state the rest of OrgMe works.
 */
export interface AiState extends Omit<AiStatus, "ready"> {
  state: "ready" | "not-set-up" | "not-started" | "failed";
}
