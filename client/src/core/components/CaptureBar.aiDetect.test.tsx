// id: ADR-0007
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CaptureBar, aiDetectedLine } from "./CaptureBar.tsx";
import { AssistantPanelProvider } from "../../ai/lib/assistantPanel.tsx";
import { CLOUD_AI } from "../../ai/testing/aiStates.ts";
import type { CreatedEntry } from "../lib/api.ts";

/**
 * AI type detection in the capture bar (ADR-0007 decision 10): the bar sends
 * a text without a type marker with `classify` and no `type`, and shows what
 * the AI chose after the save.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function entry(fields: Partial<CreatedEntry>): CreatedEntry {
  return {
    id: "e1",
    date: "2026-11-26",
    time: "16:00",
    type: "note",
    content: "x",
    status: "open",
    priority: null,
    complexity: null,
    deadline: null,
    follow_up: null,
    repeat: null,
    duration: null,
    last_day: null,
    location: null,
    deleted: 0,
    created_at: "",
    updated_at: "",
    file_path: "",
    entities: [],
    detectedByAi: true,
    ...fields,
  };
}

describe("aiDetectedLine", () => {
  it("names the day and time of an event", () => {
    expect(
      aiDetectedLine(
        entry({ type: "event", date: "2026-11-27", time: "10:00" }),
        "de",
      ),
    ).toBe("Als Termin erkannt: 27. Nov. 2026, 10:00");
  });

  it("names the Frist of a task", () => {
    expect(
      aiDetectedLine(entry({ type: "task", deadline: "2026-11-30" }), "de"),
    ).toBe("Als Aufgabe erkannt, Frist 30. Nov. 2026");
    expect(aiDetectedLine(entry({ type: "task" }), "de")).toBe(
      "Als Aufgabe erkannt",
    );
  });

  it("names a note", () => {
    expect(aiDetectedLine(entry({ type: "note" }), "de")).toBe(
      "Als Notiz erkannt",
    );
  });

  it("shows nothing when the fixed rules decided", () => {
    expect(aiDetectedLine(entry({ detectedByAi: false }), "de")).toBeNull();
  });

  it("names the same in English", () => {
    expect(
      aiDetectedLine(entry({ type: "task", deadline: "2026-11-30" }), "en"),
    ).toBe("Found a task, deadline 30 Nov 2026");
  });
});

function stubFetch(created: CreatedEntry, settings: object = {}) {
  const posts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST" && url.startsWith("/api/entries")) {
        posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      }
      const body = url.startsWith("/api/settings")
        ? { meName: "", ...settings }
        : url === "/api/ai/status"
          ? CLOUD_AI
          : url.startsWith("/api/entities")
            ? []
            : url.startsWith("/api/entries")
              ? created
              : {};
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => body,
      } as unknown as Response;
    }),
  );
  return posts;
}

function renderBar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AssistantPanelProvider>
        <CaptureBar />
      </AssistantPanelProvider>
    </QueryClientProvider>,
  );
  return screen.getByPlaceholderText(/Was gibt's Neues\?/);
}

describe("CaptureBar with AI type detection", () => {
  it("sends a text without a marker with classify and no type, then shows the AI's choice", async () => {
    const posts = stubFetch(
      entry({ type: "event", date: "2026-11-27", time: "10:00" }),
    );
    const textarea = renderBar();
    fireEvent.change(textarea, {
      target: { value: "morgen 10 Uhr Zahnarzt" },
    });
    fireEvent.keyDown(textarea, { key: "Enter" });

    expect(
      await screen.findByText("Als Termin erkannt: 27. Nov. 2026, 10:00"),
    ).toBeTruthy();
    expect(posts[0]).toMatchObject({
      content: "morgen 10 Uhr Zahnarzt",
      classify: true,
    });
    expect(posts[0]).not.toHaveProperty("type");
  });

  const RECEIVER_LINE =
    /geht der Text an Anthropic \(api\.anthropic\.com, außerhalb/;

  it("names who receives the text while the switch is on", async () => {
    stubFetch(entry({}), { aiCaptureClassify: true });
    renderBar();
    expect(await screen.findByText(RECEIVER_LINE)).toBeTruthy();
  });

  it("names nobody while the switch is off", async () => {
    stubFetch(entry({}));
    renderBar();
    await expect(screen.findByText(RECEIVER_LINE)).rejects.toThrow();
  });

  it("sends the type of a marker", async () => {
    const posts = stubFetch(entry({ type: "event", detectedByAi: false }));
    const textarea = renderBar();
    fireEvent.change(textarea, { target: { value: "event: Teammeeting" } });
    fireEvent.keyDown(textarea, { key: "Enter" });

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ type: "event", classify: true });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
