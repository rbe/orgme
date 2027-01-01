// id: ADR-0011
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { AssistantPanelProvider } from "../../ai/lib/assistantPanel.tsx";
import { createAppQueryClient } from "../lib/queryClient.ts";
import { CaptureBar } from "./CaptureBar.tsx";

/**
 * A capture with a name that was typed and not picked: the bar first asks the
 * server for the entity, then saves the entry once, linked to that entity.
 */

const ANNA = { id: "anna-id", type: "person", name: "Anna" };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function answer(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** A server that already has the person Anna. */
function stubServerWithAnna() {
  const saved: { mentionIds: string[] }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const isPost = init?.method === "POST";
      if (isPost && url.startsWith("/api/entries")) {
        saved.push(JSON.parse(String(init.body)));
        return answer(201, { id: "e1", type: "task", detectedByAi: false });
      }
      if (url.startsWith("/api/entities"))
        return isPost
          ? answer(409, { error: "Gibt es schon" })
          : answer(200, [ANNA]);
      return answer(200, url.startsWith("/api/settings") ? { meName: "" } : {});
    }),
  );
  return saved;
}

function openBar(): HTMLTextAreaElement {
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <AssistantPanelProvider>
        <CaptureBar />
      </AssistantPanelProvider>
    </QueryClientProvider>,
  );
  return screen.getByRole("textbox", { name: "Neuer Eintrag" });
}

describe("the help of the CaptureBar", () => {
  it("names the chosen suggestion to a screen reader", async () => {
    stubServerWithAnna();
    const bar = openBar();
    fireEvent.change(bar, { target: { value: "@An" } });
    const anna = await screen.findByRole("option", { name: /Anna/ });
    expect(bar.getAttribute("aria-activedescendant")).toBe(anna.id);
    fireEvent.keyDown(bar, { key: "ArrowDown" });
    const create = screen.getByRole("option", { name: /erstellen/ });
    expect(bar.getAttribute("aria-activedescendant")).toBe(create.id);
    expect(create.getAttribute("aria-selected")).toBe("true");
  });

  it("closes the date picker with Escape and goes back to the text", () => {
    stubServerWithAnna();
    const bar = openBar();
    fireEvent.change(bar, { target: { value: "todo: x !2026-12-24" } });
    const day = screen.getByRole("button", { name: "24" });
    expect(day.getAttribute("aria-pressed")).toBe("true");
    day.focus();
    fireEvent.keyDown(day, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "24" })).toBeNull();
    expect(document.activeElement).toBe(bar);
  });
});

describe("CaptureBar with a typed name", () => {
  it("saves once for two Enters, and links a name in another letter case", async () => {
    const saved = stubServerWithAnna();
    const bar = openBar();
    fireEvent.change(bar, { target: { value: "todo: @anna Bericht" } });
    fireEvent.keyDown(bar, { key: "Enter" });
    fireEvent.keyDown(bar, { key: "Enter" });

    await waitFor(() => expect(bar.value).toBe(""));
    expect(saved).toHaveLength(1);
    expect(saved[0].mentionIds).toEqual(["anna-id"]);
  });
});
