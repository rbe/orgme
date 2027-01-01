import js from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier";
import { defineConfig } from "eslint/config";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

// Config notes (the former build skill held them):
// - `npx eslint .` reports no warning today. A new warning is a defect to fix.
// - `no-empty` allows an empty `catch` block when it is intentional.
// - Boundaries: client/ may import shared/ and not server/. server/ may import
//   shared/ and not client/. shared/ imports neither (no JSX, no Node APIs, no
//   client stylesheets). tsconfig.client.json and tsconfig.server.json make the
//   compiler enforce this (ADR-0001 decision 4).

const rhFlat = reactHooks.configs.flat.recommended;
const rrVite = reactRefresh.configs.vite;

export default defineConfig(
  { ignores: ["dist", "build", "lib/**", ".claude/worktrees/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "no-empty": ["error", { allowEmptyCatch: true }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    files: ["**/*.{ts,mts,cts,tsx}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    files: ["scripts/**/*.mjs", "test/**/*.mjs"],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: ["client/**/*.{ts,tsx}"],
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      ...rhFlat.plugins,
      ...rrVite.plugins,
    },
    rules: {
      ...rhFlat.rules,
      ...rrVite.rules,
      "react-refresh/only-export-components": [
        "error",
        { allowConstantExport: true, allowExportNames: ["ICON_MAP"] },
      ],
    },
  },
  {
    files: ["server/**/*.ts"],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: [
      "server/src/ai/agentRoutes.ts",
      "server/src/ai/routes.ts",
      "server/src/ai/**/*.ts",
      "server/src/entities/routes.ts",
      "server/src/journal/routes.ts",
    ],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    files: [
      "client/src/**/components/**/*.{ts,tsx}",
      "client/src/**/views/**/*.{ts,tsx}",
      "client/src/core/lib/api.ts",
    ],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/immutability": "off",
      "react-hooks/exhaustive-deps": "off",
      "react-refresh/only-export-components": "off",
      "no-useless-escape": "off",
    },
  },
  {
    files: ["shared/**/*.ts"],
    languageOptions: {
      globals: { ...globals.es2021 },
    },
  },
  eslintConfigPrettier,
);
