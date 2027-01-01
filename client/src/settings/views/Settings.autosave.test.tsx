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

const FETCH_SERVER = {
  name: "Mail",
  transport: "http" as const,
  url: "http://localhost:3100",
  enabled: true,
};

const STORED: AppSettings = {
  dataDir: "/data",
  meName: "Alex",
  meId: "me",
  aiThinking: false,
  aiCaptureClassify: false,
  aiSubsystemTools: {},
  mcpServers: [FETCH_SERVER],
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

/** The switch of an MCP server of the catalog. */
const switchOf = (name: string) =>
  screen.getByRole("switch", { name: `${name} einschalten` });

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

  it("stores a server that needs a key only with its whole key", async () => {
    const saved = await openSettings();

    fireEvent.click(switchOf("Brave Search"));
    await screen.findByText(/^Noch nicht gespeichert/);
    const key = screen.getByLabelText(/^Brave-API-Schlüssel/);
    type(key, "BSA-1");
    type(key, "BSA-12");
    await settle();
    expect(saved).toEqual([]);
    fireEvent.blur(key);

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].mcpServers).toEqual([
      FETCH_SERVER,
      expect.objectContaining({
        presetId: "brave-search",
        env: { BRAVE_API_KEY: "BSA-12" },
        enabled: true,
      }),
    ]);
  });

  it("keeps the stored server while a field of it is empty", async () => {
    const saved = await openSettings();
    const url = screen.getByDisplayValue(FETCH_SERVER.url);

    type(url, "");
    fireEvent.blur(url);
    await settle();
    expect(saved).toEqual([]);

    // Switching it off works all the same.
    fireEvent.click(switchOf("Mail"));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].mcpServers).toEqual([{ ...FETCH_SERVER, enabled: false }]);
  });

  it("stores a removed server as removed", async () => {
    const saved = await openSettings();
    fireEvent.click(screen.getByRole("button", { name: "Mail entfernen" }));
    await waitFor(() => expect(saved).toEqual([{ mcpServers: [] }]));
  });

  it("takes several arguments for a command", async () => {
    const saved = await openSettings();
    fireEvent.click(
      screen.getByRole("button", { name: "Eigenen MCP-Server hinzufügen" }),
    );
    type(screen.getAllByLabelText("Servername")[1], "Eigen");
    type(screen.getByLabelText("Befehl"), "npx");
    const args = screen.getByLabelText<HTMLInputElement>(/^Argumente/);
    type(args, "-y ");
    expect(args.value).toBe("-y ");
    type(args, "-y server");
    fireEvent.keyDown(args, { key: "Enter" });

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].mcpServers![1]).toMatchObject({
      name: "Eigen",
      args: ["-y", "server"],
    });
  });
});
