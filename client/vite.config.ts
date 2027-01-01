import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import autoprefixer from "autoprefixer";
import { defineConfig } from "vitest/config";
import { DEFAULT_HTTP_PORT } from "../shared/src/kernel/httpConstants.ts";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react()],
  css: {
    postcss: {
      plugins: [autoprefixer()],
    },
  },
  build: {
    outDir: "../dist/public",
    emptyOutDir: true,
  },
  optimizeDeps: {
    // The pre-bundler of the dev server cannot load the `?raw` import of dashboard.
    exclude: ["dashboard"],
    // The UI of emailtodisk is TSX, so it is not pre-bundled, and Vite does not
    // see its import of this CommonJS module.
    include: ["react-dom/server"],
  },
  server: {
    // The port of make dev (DEV_PORT of the Makefile), also for npm run dev:client without Make.
    port: 8175,
    proxy: {
      // The Host of the browser stays, because the API compares it with the Origin
      // (ADR-0004 decision 9). The short form of Vite would replace it.
      "/api": {
        target: `http://localhost:${DEFAULT_HTTP_PORT}`,
        changeOrigin: false,
      },
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
});
