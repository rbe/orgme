// id: ADR-0007
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { LOCAL_AI } from "../../ai/testing/aiStates.ts";
import { Layout } from "./Layout.tsx";

// The „Assistent“ button of the shell header opens the one side panel in any
// view (ADR-0007, slice 2).

const SETTINGS = {
  dataDir: "/data",
  meName: "Ich",
  meId: "me",
  aiThinking: false,
  aiCaptureClassify: false,
  mcpServers: [],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Layout — Assistent", () => {
  it("opens the panel from the header button and returns focus on Escape", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const body =
          url === "/api/settings"
            ? SETTINGS
            : url === "/api/ai/status"
              ? LOCAL_AI
              : { exists: false };
        return {
          ok: true,
          status: 200,
          headers: { get: () => "application/json" },
          json: async () => body,
        } as unknown as Response;
      }),
    );
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/invoices"]}>
          <Layout />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const button = screen.getByRole("button", { name: "Assistent" });
    expect(
      screen.queryByRole("complementary", { name: "Assistent" }),
    ).toBeNull();
    button.focus();
    fireEvent.click(button);
    const panel = await screen.findByRole("complementary", {
      name: "Assistent",
    });
    expect(await screen.findByText(/^Fragen gehen mit Daten aus/)).toBeTruthy();
    fireEvent.keyDown(panel, { key: "Escape" });
    expect(
      screen.queryByRole("complementary", { name: "Assistent" }),
    ).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});
