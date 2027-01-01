import type { AiState } from "../../../../shared/src/ai/aiTypes.ts";

/** What `GET /api/ai/status` answers in the tests of the client. */
export const LOCAL_AI: AiState = {
  state: "ready",
  provider: "ollama",
  model: "llama3",
  host: "localhost:11434",
  external: false,
};

export const CLOUD_AI: AiState = {
  state: "ready",
  provider: "anthropic",
  model: "claude-x",
  host: "api.anthropic.com",
  external: true,
};

export const NO_AI_SET_UP: AiState = {
  state: "not-set-up",
  provider: null,
  model: null,
  host: null,
  external: false,
};

export const AI_FAILED: AiState = { ...NO_AI_SET_UP, state: "failed" };

export const AI_NOT_STARTED: AiState = {
  ...NO_AI_SET_UP,
  state: "not-started",
};
