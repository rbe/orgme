import express from "express";
import http from "node:http";
import https from "node:https";
import path from "path";
import { httpsEnabled, PORT, resolveBindHost } from "./core/config.ts";
import { ensureServerCertificate } from "./core/tlsCert.ts";
import { bootstrapApp } from "./core/bootstrapApp.ts";
import { settingsRouter } from "./settings/routes.ts";
import { warnAboutRetiredAiSettings } from "./settings/retiredAiSettings.ts";
import { createInvoicesRouter } from "./invoices/routes.ts";
import { orgMeSettings } from "./invoices/invoiceSellers.ts";
import { entitiesRouter } from "./entities/routes.ts";
import { entriesRouter } from "./journal/routes.ts";
import { searchRouter } from "./search/routes.ts";
import { calendarRouter } from "./calendar/routes.ts";
import { settingsFolder } from "./calendar/icloud/loginFile.ts";
import { createICloudRouter } from "./calendar/icloud/routes.ts";
import { aiRouter } from "./ai/routes.ts";
import { aiServiceRouter } from "./ai/aiServiceRoutes.ts";
import { agentRouter, closeMCPCache } from "./ai/agentRoutes.ts";
import { mcpRouter } from "./ai/mcpRoutes.ts";
import { getStore } from "./core/store.ts";
import { apiErrorHandler } from "./core/errorHandler.ts";
import { applyStaticHandler } from "./core/static.ts";
import { localRequestGuard } from "./core/localRequestGuard.ts";
import { ACCESS_DIR_NAME } from "./access/accessTokens.ts";
import { protectOrgMe } from "./access/protectOrgMe.ts";
import { createSubsystemsRouter } from "./subsystems/routes.ts";

const dataDir = bootstrapApp();

warnAboutRetiredAiSettings((key) => getStore().getSetting(key));

const app = express();
// First, before any parser, route or static file: a request whose Host or
// Origin is not local is refused (ADR-0004 decision 9, ORGME-DNS-REBIND).
app.use(localRequestGuard);
// Then the sign-in, before every router: only /api/session answers a caller
// without a token or a cookie (ADR-0004 decision 12).
protectOrgMe(app, dataDir);
// Before the JSON parser: the forwarding route streams each body unchanged
// to the subsystem (ADR-0025 decision 4).
app.use("/api/subsystems", createSubsystemsRouter(dataDir));
// Before the JSON parser too: the template upload is a raw body of up to 25 MB.
app.use("/api/invoices", createInvoicesRouter(dataDir, orgMeSettings()));
// Before the JSON parser too: the settings page of the AI service (ADR-0007
// decision 9).
app.use("/api/ai/service", aiServiceRouter);
app.use(express.json({ limit: "10mb" }));

app.use("/api/settings", settingsRouter);
app.use("/api/entities", entitiesRouter);
app.use("/api/entries", entriesRouter);
app.use("/api/search", searchRouter);
// Only the buttons of the owner reach iCloud (ADR-2027-01-01-rs6).
app.use("/api/calendar/icloud", createICloudRouter());
app.use("/api/calendar", calendarRouter);
app.use("/api/ai", aiRouter);
app.use("/api/ai", agentRouter);
// OrgMe as an MCP server for clients on this machine (ADR-0007).
app.use("/mcp", mcpRouter);

app.get("/api/recycle", (_req, res) => {
  const store = getStore();
  res.json({
    entries: store.getDeletedEntries(),
    entities: store.getDeletedEntities(),
  });
});

applyStaticHandler(app);

app.use(apiErrorHandler);

const bindHost = resolveBindHost();
const useHttps = httpsEnabled();

function onListen() {
  // The container is opened as https://127.0.0.1 so the Host guard sees
  // loopback. Dev stays on http://localhost:<port>.
  const url = useHttps
    ? PORT === 443
      ? "https://127.0.0.1"
      : `https://127.0.0.1:${PORT}`
    : `http://localhost:${PORT}`;
  console.log(`App at ${url}`);
  console.log(`Data: ${dataDir}`);
  console.log(`Settings: ${settingsFolder()}`);
  console.log(`Access tokens: ${path.join(dataDir, ACCESS_DIR_NAME)}`);
}

if (useHttps) {
  const tls = ensureServerCertificate({
    certPath: path.join(dataDir, "tls", "cert.pem"),
    keyPath: path.join(dataDir, "tls", "key.pem"),
  });
  https
    .createServer({ cert: tls.cert, key: tls.key }, app)
    .listen(PORT, bindHost, onListen);
} else {
  http.createServer(app).listen(PORT, bindHost, onListen);
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    await closeMCPCache();
    // A write within the last 500 ms is still sitting in the store's debounce
    // timer; `process.exit` would drop it. Never throws.
    getStore().flushPendingSave();
    process.exit(0);
  });
}
