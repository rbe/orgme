import { defineConfig } from "vitest/config";

// make test-changed runs `vitest related` from the checkout root. The two
// projects are the client suite and the server suite that npm test runs.
export default defineConfig({
  test: {
    projects: ["client/vite.config.ts", "vitest.server.config.ts"],
    passWithNoTests: true,
  },
});
