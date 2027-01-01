import { Router } from "express";
import type { Request, Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createOrgMeMcpServer } from "./mcpServer.ts";

/**
 * `POST /mcp`: the MCP endpoint (ADR-0007). Stateless Streamable HTTP: every
 * request gets its own server and transport, closed when the response closes.
 * Mounted behind `localRequestGuard`, like every router. A client of this
 * route is an MCP client, not a view: errors are JSON-RPC bodies.
 */
export const mcpRouter = Router();

function jsonRpcError(res: Response, status: number, message: string) {
  res.status(status).json({
    jsonrpc: "2.0",
    error: { code: -32000, message },
    id: null,
  });
}

mcpRouter.post("/", async (req: Request, res: Response) => {
  try {
    const server = await createOrgMeMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("[mcp] request failed:", err);
    if (!res.headersSent) jsonRpcError(res, 500, "Interner Serverfehler");
  }
});

// Stateless: there is no session to stream to or to end.
function methodNotAllowed(_req: Request, res: Response) {
  res.setHeader("Allow", "POST");
  jsonRpcError(res, 405, "Method not allowed.");
}
mcpRouter.get("/", methodNotAllowed);
mcpRouter.delete("/", methodNotAllowed);
