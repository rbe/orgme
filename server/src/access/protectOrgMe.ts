import type { Express } from "express";
import { requireMcpToken, requireSignIn } from "./accessGuards.ts";
import { ensureAccessToken } from "./accessTokens.ts";
import { createSessionRouter } from "./sessionRoutes.ts";

/**
 * Writes the missing secrets and closes `/api` and `/mcp` for every caller
 * without one (ADR-0004 decision 12). `index.ts` calls it right after
 * `localRequestGuard`, so no router comes before it.
 */
export function protectOrgMe(app: Express, dataRoot: string): void {
  ensureAccessToken(dataRoot, "token");
  ensureAccessToken(dataRoot, "mcp-token");
  app.use("/api/session", createSessionRouter(dataRoot));
  app.use("/api", requireSignIn(dataRoot));
  app.use("/mcp", requireMcpToken(dataRoot));
}
