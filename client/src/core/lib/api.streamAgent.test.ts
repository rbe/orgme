// id: ADR-0007
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentStreamEvent } from "./api.ts";
import { streamAgent } from "./api.ts";

/** A stream of the assistant that breaks off must not leave the chat busy. */

afterEach(() => vi.unstubAllGlobals());

async function eventsOf(text: string): Promise<AgentStreamEvent[]> {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(text)),
  );
  const events: AgentStreamEvent[] = [];
  streamAgent({ messages: [] }, (event) => events.push(event));
  await vi.waitFor(() =>
    expect(["done", "error"]).toContain(events.at(-1)?.type),
  );
  return events;
}

describe("streamAgent", () => {
  it("reports an error when the stream ends without its last event", async () => {
    const events = await eventsOf('data: {"type":"token","content":"Hal"}\n\n');
    expect(events.map((e) => e.type)).toEqual(["token", "error"]);
  });

  it("adds nothing after the last event of a whole stream", async () => {
    const events = await eventsOf('data: {"type":"done","content":""}\n\n');
    expect(events.map((e) => e.type)).toEqual(["done"]);
  });
});
