import express from "express";
import type { Express, Request, Response } from "express";
import fs from "fs";
import path from "path";
import { assets } from "../../embedded-assets.js";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

export function applyStaticHandler(app: Express): void {
  // Registered after every API router, so it only sees paths none of them
  // handled. Without it the SPA fallback below answered an unknown `/api/`
  // path with `200` and `index.html` (ORGME-API-404-HTML); in development,
  // without a build, Express answered its own HTML 404.
  app.all(/^\/api(\/|$)/, (_req: Request, res: Response) => {
    res.status(404).json({ error: "Unbekannte API-Adresse" });
  });

  // An MCP client that got a 401 looks here for a login server. There is none,
  // and the page below would be a wrong answer (ADR-0024 decision 3).
  app.all(/^\/\.well-known(\/|$)/, (_req: Request, res: Response) => {
    res.status(404).json({ error: "Unbekannte Adresse" });
  });

  if (assets) {
    const embeddedAssets = assets;
    app.get("*", (req: Request, res: Response) => {
      const key = req.path === "/" ? "/index.html" : req.path;
      const assetKey = embeddedAssets[key] !== undefined ? key : "/index.html";
      const buf = embeddedAssets[assetKey];
      const mime = MIME[path.extname(assetKey)] ?? "application/octet-stream";
      res.setHeader("Content-Type", mime);
      res.send(buf);
    });
  } else {
    // Dev: serve from dist/public if it exists (optional, Vite proxy handles API)
    const distDir = path.join(
      path.dirname(new URL(import.meta.url).pathname),
      "..",
      "..",
      "..",
      "dist",
      "public",
    );
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req: Request, res: Response) =>
        res.sendFile(path.join(distDir, "index.html")),
      );
    }
  }
}
