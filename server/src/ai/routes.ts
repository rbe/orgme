import { Router } from "express";
import { AI_FAILURE_TEXT } from "./aiFailureText.ts";
import { aiState, toolsOfAiService } from "./aiService.ts";
import { sourcesOf } from "./aiServiceTools.ts";
import { CompletionError, runCompletion } from "./complete.ts";
import { stopOnDisconnect } from "./stopOnDisconnect.ts";

export const aiRouter = Router();

// GET /api/ai/status — which AI OrgMe has, for the notices and the AI buttons
aiRouter.get("/status", async (_req, res) => {
  res.json(await aiState());
});

// GET /api/ai/tools — where the tools of the AI service come from that the
// assistant has now, for the notice above the chat. `sources` is null when the
// list does not load (ADR-0007 decision 5).
aiRouter.get("/tools", async (_req, res) => {
  const tools = await toolsOfAiService();
  res.json({ sources: tools && sourcesOf(tools) });
});

// POST /api/ai/complete — body { messages, system? }, answers { content, model }
aiRouter.post("/complete", async (req, res) => {
  // The browser closes the request when the owner stops the answer; the
  // request to the AI then stops too (ADR-0007 decision 11).
  const stop = stopOnDisconnect(res);
  try {
    const { messages, system } = req.body ?? {};
    const result = await runCompletion({
      messages,
      system,
      signal: stop.signal,
    });
    return res.json(result);
  } catch (err: unknown) {
    // An abort by the owner is no failure, and nobody is left to answer.
    if (stop.signal.aborted) return;
    // `runCompletion` wraps failures of the AI in copy of its own, so a
    // `CompletionError` is safe to show.
    if (err instanceof CompletionError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error("[ai] completion error:", err);
    return res.status(502).json({ error: AI_FAILURE_TEXT.other });
  }
});
