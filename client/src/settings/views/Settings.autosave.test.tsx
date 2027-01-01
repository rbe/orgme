// id: ADR-0007 ADR-2027-01-01-z9a
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { AppSettings } from "../../../../shared/src/journal/journalTypes.ts";
import { LOCAL_AI } from "../../ai/testing/aiStates.ts";
import { Settings } from "./Settings.tsx";

// Decision 9: Einstellungen has no save button. A switch is stored at once, and
// a text when the owner leaves the field, so that no half-typed value is stored.

const STORED: AppSettings = {
  dataDir: "/data",
  meName: "Alex",
  meId: "me",
  aiThinking: false,
  aiCaptureClassify: false,
  aiSubsystemTools: {},
};

/** A server that stores each change, as `/api/settings` does. */
async function openSettings() {
  let stored = STORED;
  const saved: Partial<AppSettings>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/settings" && init?.method === "POST") {
        const change = JSON.parse(String(init.body)) as Partial<AppSettings>;
        saved.push(change);
        stored = { ...stored, ...change };
      }
      if (url === "/api/settings") return Response.json(stored);
      if (url === "/api/ai/status") return Response.json(LOCAL_AI);
      if (url === "/api/subsystems") return Response.json({ subsystems: [] });
      return Response.json({ error: "unknown" }, { status: 404 });
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole("switch", { name: "Eingaben mit KI einordnen" });
  return saved;
}

const type = (box: HTMLElement, value: string) =>
  fireEvent.change(box, { target: { value } });

/** Lets a save that should not happen reach the server. */
const settle = () => new Promise((r) => setTimeout(r, 20));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Einstellungen without a save button", () => {
  it("stores two quick switches, each with its own change only", async () => {
    const saved = await openSettings();
    const classify = screen.getByRole("switch", {
      name: "Eingaben mit KI einordnen",
    });

    fireEvent.click(classify);
    fireEvent.click(screen.getByRole("switch", { name: "Erweitertes Denken" }));

    expect(await screen.findByText("Gespeichert")).toBeTruthy();
    expect(saved).toEqual([{ aiCaptureClassify: true }, { aiThinking: true }]);
    expect(classify.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText("Einstellungen speichern")).toBeNull();
  });

  it("has the switch of the daily message, which is off", async () => {
    await openSettings();
    const daily = screen.getByRole("switch", {
      name: "Tägliche Meldung des Browsers",
    });
    expect(daily.getAttribute("aria-checked")).toBe("false");
  });

  it("stores the name when the owner leaves the field", async () => {
    const saved = await openSettings();
    const name = screen.getByLabelText<HTMLInputElement>("Dein Name (@me)");

    type(name, "Alexa");
    await settle();
    expect(saved).toEqual([]);
    fireEvent.blur(name);

    await waitFor(() => expect(saved).toEqual([{ meName: "Alexa" }]));
  });

  it("brings the stored name back for an empty one", async () => {
    const saved = await openSettings();
    const name = screen.getByLabelText<HTMLInputElement>("Dein Name (@me)");

    type(name, " ");
    fireEvent.blur(name);

    await waitFor(() => expect(name.value).toBe("Alex"));
    expect(saved).toEqual([]);
  });

  it("says where the web tools, the memory, and the MCP servers are", async () => {
    await openSettings();
    expect(
      screen.getByText(/eigene MCP-Server ein\.$/).previousElementSibling
        ?.textContent,
    ).toBe("KI-Einstellungen öffnen");
  });
});
