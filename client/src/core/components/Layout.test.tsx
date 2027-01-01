// id: ADR-0026 ADR-2027-01-01-z9a
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { LOCAL_AI } from "../../ai/testing/aiStates.ts";
import { Layout } from "./Layout.tsx";

// The shell on the design package: one language switch (decision 10), the
// theme of the system until the owner chooses one (decision 5), and the
// sidebar as a drawer on a phone.

const SETTINGS = {
  dataDir: "/data",
  meName: "Alex",
  meId: "me",
  aiThinking: false,
  aiCaptureClassify: false,
  mcpServers: [],
};
const ANSWERS: Record<string, unknown> = {
  "/api/settings": SETTINGS,
  "/api/ai/status": LOCAL_AI,
  "/api/subsystems": {
    subsystems: [
      { name: "beispiel", state: "not-started", detail: "", startHint: "" },
    ],
  },
};

/** A browser whose media queries match when `matches` says so. */
function openShell(
  matches: (query: string) => boolean = () => false,
  entryAnswers: Record<string, unknown> = {},
) {
  const answers = { ...ANSWERS, ...entryAnswers };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      Response.json(answers[String(input)] ?? {}),
    ),
  );
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matches(query),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/today"]}>
        <Layout />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const theme = () => document.documentElement.getAttribute("data-theme");

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("the shell", () => {
  it("shows the message of the day on each page, when the owner turned it on", async () => {
    const shown = vi.fn();
    vi.stubGlobal(
      "Notification",
      class {
        static permission = "granted";
        constructor(title: string) {
          shown(title);
        }
      },
    );
    vi.useFakeTimers({ now: new Date(2027, 0, 5, 9, 0) });
    localStorage.setItem("orgme.reminders", "on");
    const task = { id: "t", content: "Pay rent", status: "open" };
    openShell(undefined, {
      "/api/entries?type=task&dueUntil=2027-01-04": [],
      "/api/entries?deadline=2027-01-05": [task],
      "/api/entries?followUpUntil=2027-01-05": [task],
    });
    await act(() => vi.advanceTimersByTimeAsync(70_000));
    expect(shown.mock.calls).toEqual([["Heute offen: 1"]]);
  });

  it("changes the sidebar, the header, and the capture bar with one switch", async () => {
    openShell();
    expect(await screen.findByText("Nicht gestartet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "English" }));

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(within(nav).getByRole("link", { name: "Tasks" })).toBeTruthy();
    expect(within(nav).getByText("Not started")).toBeTruthy();
    expect(
      screen.getByRole("textbox", { name: "Search notes, tasks, and events" }),
    ).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "New entry" })).toBeTruthy();
    expect(document.documentElement.lang).toBe("en");

    fireEvent.click(screen.getByRole("button", { name: "Deutsch" }));
    expect(within(nav).getByRole("link", { name: "Aufgaben" })).toBeTruthy();
  });

  it("follows the theme of the system until the owner chooses one", () => {
    const darkSystem = (query: string) => query.includes("dark");
    openShell(darkSystem);
    expect(theme()).toBe("dark");
    fireEvent.click(
      screen.getByRole("button", { name: "Zu hellem Modus wechseln" }),
    );
    expect(theme()).toBe("light");

    cleanup();
    openShell(darkSystem);
    expect(theme()).toBe("light");
  });

  it("takes over only „dark“ of the old theme, which wrote „light“ on its own", () => {
    const darkSystem = (query: string) => query.includes("dark");
    localStorage.setItem("orgme-theme", "light");
    openShell(darkSystem);
    expect(theme()).toBe("dark");

    cleanup();
    localStorage.setItem("orgme-theme", "dark");
    openShell();
    expect(theme()).toBe("dark");
  });

  it("opens the sidebar as a drawer on a phone and closes it with the page", () => {
    openShell((query) => query.includes("max-width"));
    const nav = document.getElementById("shell-nav")!;
    const button = screen.getByRole("button", { name: "Navigation öffnen" });
    expect(nav.hasAttribute("inert")).toBe(true);

    fireEvent.click(button);
    expect(nav.hasAttribute("inert")).toBe(false);
    expect(nav.contains(document.activeElement)).toBe(true);
    // On a phone the switch of the language stands in the drawer.
    expect(within(nav).getByRole("button", { name: "English" })).toBeTruthy();

    act(() => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    expect(nav.hasAttribute("inert")).toBe(true);
    expect(document.activeElement).toBe(button);

    fireEvent.click(button);
    fireEvent.click(within(nav).getByRole("link", { name: "Aufgaben" }));
    expect(nav.hasAttribute("inert")).toBe(true);
    fireEvent.click(button);
    fireEvent.click(within(nav).getByRole("link", { name: "Heute" }));
    expect(nav.hasAttribute("inert")).toBe(true);
  });
});
