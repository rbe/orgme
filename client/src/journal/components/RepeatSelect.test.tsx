// id: ADR-2027-01-01-6ey ADR-0026
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AssistantPanelProvider } from "../../ai/lib/assistantPanel.tsx";
import { CaptureBar } from "../../core/components/CaptureBar.tsx";
import type { Entry } from "../../core/lib/api.ts";
import { repeatText } from "../lib/repeatTexts.ts";
import { EntryCard } from "./EntryCard.tsx";

const TASK: Entry = {
  id: "t1",
  date: "2027-01-01",
  time: "09:00",
  type: "task",
  content: "Pay rent",
  status: "open",
  priority: null,
  complexity: null,
  deadline: "2027-02-01",
  follow_up: null,
  repeat: "1m",
  duration: null,
  last_day: null,
  location: null,
  deleted: 0,
  created_at: "",
  updated_at: "",
  file_path: "",
  entities: [],
};

let sent: Record<string, unknown>[];

beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const isWrite = String(input).startsWith("/api/entries") && !!init?.body;
      if (isWrite) sent.push(JSON.parse(String(init.body)));
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => (isWrite ? { ...TASK, detectedByAi: false } : {}),
      } as unknown as Response;
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderWithClient(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AssistantPanelProvider>{node}</AssistantPanelProvider>
    </QueryClientProvider>,
  );
}

const repeatSelect = () =>
  screen.queryByLabelText<HTMLSelectElement>("Wiederholung");

describe("repeatText", () => {
  it("names a rule in both languages", () => {
    expect(repeatText("1m@31", "de")).toBe("jeden Monat");
    expect(repeatText("2w", "de")).toBe("alle 2 Wochen");
    expect(repeatText("3m", "en")).toBe("every 3 months");
  });
});

describe("the repetition on the card of a task", () => {
  it("shows the rule and sends a new one", async () => {
    renderWithClient(<EntryCard entry={TASK} />);
    expect(repeatSelect()?.selectedOptions[0].text).toBe("jeden Monat");
    fireEvent.change(repeatSelect()!, { target: { value: "" } });
    await waitFor(() => expect(sent).toEqual([{ repeat: "" }]));
  });

  it("shows a rule that is not among the usual ones", () => {
    renderWithClient(<EntryCard entry={{ ...TASK, repeat: "5m@31" }} />);
    expect(repeatSelect()?.selectedOptions[0].text).toBe("alle 5 Monate");
  });

  it("is on a finished task that still holds the rule, so it can end", () => {
    renderWithClient(<EntryCard entry={{ ...TASK, status: "finished" }} />);
    expect(repeatSelect()?.value).toBe("1m");
  });

  it("is not on a note or a finished task without a rule", () => {
    renderWithClient(
      <>
        <EntryCard entry={{ ...TASK, type: "note", repeat: null }} />
        <EntryCard entry={{ ...TASK, status: "finished", repeat: null }} />
      </>,
    );
    expect(repeatSelect()).toBeNull();
  });
});

describe("the repetition in the capture bar", () => {
  async function capture(text: string) {
    fireEvent.change(screen.getByLabelText("Neuer Eintrag"), {
      target: { value: text },
    });
    fireEvent.click(screen.getByLabelText("Eintrag speichern"));
    await waitFor(() => expect(sent).toHaveLength(1));
  }

  it("sends the rule of a phrase without a type and shows what was saved", async () => {
    renderWithClient(<CaptureBar />);
    await capture("pay rent every month");
    expect(sent[0]).toMatchObject({
      content: "pay rent every month",
      repeat: "1m",
      classify: true,
    });
    expect(sent[0]).not.toHaveProperty("type");
    expect(
      await screen.findByText(
        "Aufgabe gespeichert, jeden Monat, Frist 1. Feb. 2027",
      ),
    ).toBeTruthy();
  });

  it("turns the repetition off for an event", async () => {
    renderWithClient(<CaptureBar />);
    fireEvent.click(screen.getByLabelText("Weitere Optionen anzeigen"));
    fireEvent.change(repeatSelect()!, { target: { value: "2w" } });
    fireEvent.change(screen.getByLabelText("Neuer Eintrag"), {
      target: { value: "event: choir" },
    });
    expect(repeatSelect()).toMatchObject({ disabled: true, value: "" });
    await capture("event: choir");
    expect(sent[0]).toMatchObject({ type: "event" });
    expect(sent[0]).not.toHaveProperty("repeat");
  });

  it("makes a task of a text with a chosen repetition", async () => {
    renderWithClient(<CaptureBar />);
    fireEvent.click(screen.getByLabelText("Weitere Optionen anzeigen"));
    fireEvent.change(repeatSelect()!, { target: { value: "2w" } });
    await capture("water the plants");
    expect(sent[0]).toMatchObject({ type: "task", repeat: "2w" });
  });
});
