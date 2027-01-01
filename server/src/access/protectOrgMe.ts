import type { Express } from "express";
import { LOGIN_PATHS } from "@rbe/orgme-contract";
import {
  requireLogin,
  requireMcpToken,
  requireSignIn,
} from "./accessGuards.ts";
import { ensureAccessToken } from "./accessTokens.ts";
import { createLoginRouter } from "./loginRoutes.ts";
import { loginClientFolder, loginService } from "./loginService.ts";
import {
  createLoginSessionRouter,
  createSessionRouter,
} from "./sessionRoutes.ts";

/**
 * Writes the missing secrets and closes `/api` and `/mcp` for every caller
 * without one (ADR-0004 decision 12). With a login service, that service signs
 * the browser in, and OrgMe has no sign-in link of its own. `index.ts` calls it right after
 * `localRequestGuard`, so no router comes before it.
 */
export function protectOrgMe(app: Express, dataRoot: string): void {
  ensureAccessToken(dataRoot, "token");
  ensureAccessToken(dataRoot, "mcp-token");
  const folder = loginClientFolder();
  if (folder === null) {
    app.use("/api/session", createSessionRouter(dataRoot));
    app.use("/api", requireSignIn(dataRoot));
  } else {
    const service = loginService(folder);
    app.use(LOGIN_PATHS.start, createLoginRouter(service));
    app.use("/api/session", createLoginSessionRouter(service));
    app.use("/api", requireLogin(dataRoot, service));
  }
  app.use("/mcp", requireMcpToken(dataRoot));
}
