import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: [
      "server/src/**/*.{test,spec}.ts",
      "shared/src/**/*.{test,spec}.ts",
      "test/**/*.{test,spec}.ts",
      "test/**/*.test.mjs",
    ],
    passWithNoTests: true,
  },
});
