// id: ADR-0007
// id: ADR-0025
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OWNER_ACTION_HEADER } from "@rbe/orgme-contract";
import { runCompletion } from "./complete.ts";
import { startFakeAiService, type FakeAiService } from "./fakeAiService.ts";

/** One question through the AI service (ADR-0007 decision 2). */

let ai: FakeAiService;
beforeAll(async () => {
  ai = await startFakeAiService();
});
afterAll(() => ai.close());
beforeEach(() => {
  ai.questions = [];
});

const HELLO = { role: "user" as const, content: "Hi" };

describe("runCompletion", () => {
  it("sends the system prompt first and answers the text and the model", async () => {
    ai.script = [{ answer: "Hallo" }];

    const answer = await runCompletion({ system: "Kurz.", messages: [HELLO] });

    expect(answer).toEqual({ content: "Hallo", model: "llama3" });
    // No model and no limit: the settings of the service decide them.
    expect(ai.questions[0].body).toEqual({
      messages: [{ role: "system", content: "Kurz." }, HELLO],
    });
  });

  it("says that the owner started the request", async () => {
    await runCompletion({ messages: [HELLO] });
    expect(ai.questions[0].headers[OWNER_ACTION_HEADER]).toBe("true");
  });

  it("refuses a question without a message and asks nothing", async () => {
    await expect(runCompletion({ messages: [] })).rejects.toMatchObject({
      status: 400,
    });
    expect(ai.questions).toHaveLength(0);
  });

  it("ends the request to the service on an abort", async () => {
    ai.script = ["hang"];
    const gone = ai.clientGone();
    const stop = new AbortController();
    const answer = runCompletion({ messages: [HELLO], signal: stop.signal });
    await expect.poll(() => ai.questions.length).toBe(1);
    stop.abort();
    await expect(answer).rejects.toThrow();
    await gone;
  });
});
