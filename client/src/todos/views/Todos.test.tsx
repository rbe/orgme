// id: ADR-0001 ADR-0011 ADR-0026
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { chooseLanguage } from "../../core/lib/language.ts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Todos } from "./Todos.tsx";
import type { Entry } from "../../core/lib/api.ts";

/**
 * „Aufgaben“ shows the task entries in three lanes (Offen, In Arbeit,
 * Erledigt). Each lane sorts by priority divided by complexity, highest
 * first. The „Spalte“ select moves a card without a drag.
 */

beforeEach(() => localStorage.clear());

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function task(over: Partial<Entry>): Entry {
  return {
    id: "t",
    date: "2026-01-02",
    time: "09:00",
    type: "task",
    content: "",
    status: "open",
    priority: null,
    complexity: null,
    deadline: null,
    follow_up: null,
    repeat: null,
    deleted: 0,
    created_at: "",
    updated_at: "",
    file_path: "",
    entities: [],
    ...over,
  } as Entry;
}

type Call = { url: string; method: string; body?: unknown };

/** Answers the task list with `tasks` and records each request. */
function stubTasks(tasks: Entry[]): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({
        url,
        method,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      const body = url.startsWith("/api/entries?") ? tasks : {};
      return {
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => structuredClone(body),
      } as unknown as Response;
    }),
  );
  return calls;
}

function renderTodos() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Todos />
    </QueryClientProvider>,
  );
}

function lane(name: string): HTMLElement {
  return screen.getByRole("region", { name });
}

describe("Todos", () => {
  it("puts each task in the lane of its status", async () => {
    stubTasks([
      task({ id: "a", status: "open", content: "Offene Aufgabe" }),
      task({ id: "b", status: "ongoing", content: "Laufende Aufgabe" }),
      task({ id: "c", status: "finished", content: "Fertige Aufgabe" }),
    ]);
    renderTodos();
    await screen.findByText("Offene Aufgabe");
    expect(within(lane("Offen")).getByText("Offene Aufgabe")).toBeTruthy();
    expect(
      within(lane("In Arbeit")).getByText("Laufende Aufgabe"),
    ).toBeTruthy();
    expect(within(lane("Erledigt")).getByText("Fertige Aufgabe")).toBeTruthy();
  });

  it("limits only the finished tasks, and says so when the limit is reached", async () => {
    const calls = stubTasks([
      task({ id: "a", content: "Offene Aufgabe" }),
      ...Array.from({ length: 500 }, (_, i) =>
        task({ id: `f${i}`, status: "finished", content: `Fertig ${i}` }),
      ),
    ]);
    renderTodos();
    await screen.findByText("Offene Aufgabe");
    expect(calls[0]?.url).toBe("/api/entries?type=task&finishedLimit=500");
    const newest = "Hier stehen die neuesten 500, nach dem Datum des Eintrags.";
    expect(within(lane("Erledigt")).getByText(newest)).toBeTruthy();
    expect(within(lane("Offen")).queryByText(newest)).toBeNull();
    // It draws 500 cards, which takes over 5 seconds with coverage on a busy machine.
  }, 20_000);

  it("sorts a lane by priority divided by complexity, then by the earlier deadline", async () => {
    stubTasks([
      task({
        id: "slow",
        priority: "low",
        complexity: "high",
        content: "Wenig Wert",
      }),
      task({
        id: "late",
        priority: "medium",
        complexity: "medium",
        deadline: "2030-02-01",
        content: "Spätere Frist",
      }),
      task({
        id: "quick",
        priority: "high",
        complexity: "low",
        content: "Viel Wert",
      }),
      task({
        id: "early",
        priority: "medium",
        complexity: "medium",
        deadline: "2030-01-01",
        content: "Frühere Frist",
      }),
    ]);
    renderTodos();
    await screen.findByText("Viel Wert");
    const order = [...lane("Offen").querySelectorAll(".todo-move select")].map(
      (el) => el.getAttribute("aria-label"),
    );
    expect(order).toEqual([
      "Spalte ändern für „Viel Wert“",
      "Spalte ändern für „Frühere Frist“",
      "Spalte ändern für „Spätere Frist“",
      "Spalte ändern für „Wenig Wert“",
    ]);
  });

  it("counts open and overdue tasks in the header; a finished task counts in neither", async () => {
    stubTasks([
      task({ id: "a", status: "open", deadline: "2000-01-01", content: "A" }),
      task({ id: "b", status: "ongoing", content: "B" }),
      task({
        id: "c",
        status: "finished",
        deadline: "2000-01-01",
        content: "C",
      }),
    ]);
    renderTodos();
    expect(await screen.findByText(/2 offen/)).toBeTruthy();
    expect(screen.getByText("1 überfällig")).toBeTruthy();
  });

  it("moves a task with the „Spalte“ select by sending its new status", async () => {
    const calls = stubTasks([
      task({ id: "t1", status: "open", content: "Bericht schreiben" }),
    ]);
    renderTodos();
    const select = await screen.findByLabelText(
      "Spalte ändern für „Bericht schreiben“",
    );
    fireEvent.change(select, { target: { value: "ongoing" } });
    await waitFor(() => {
      expect(calls).toContainEqual({
        url: "/api/entries/t1",
        method: "PUT",
        body: { status: "ongoing" },
      });
    });
  });

  it("asks the server for high-priority tasks when „Hoch“ is chosen under Priorität", async () => {
    const calls = stubTasks([]);
    renderTodos();
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    const priorityRow = screen.getByRole("group", { name: "Priorität" });
    fireEvent.click(within(priorityRow).getByRole("button", { name: /Hoch/ }));
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.url.startsWith("/api/entries?") &&
            new URLSearchParams(c.url.split("?")[1]).get("priority") === "high",
        ),
      ).toBe(true);
    });
  });

  it("says which kind of empty it is: no task, or none for the filter", async () => {
    const calls = stubTasks([]);
    renderTodos();
    expect(await screen.findByText(/Noch keine Aufgaben/)).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole("group", { name: "Komplexität" })).getByRole(
        "button",
        { name: "Niedrig" },
      ),
    );
    expect(
      await screen.findByText("Keine Aufgabe passt zu diesem Filter."),
    ).toBeTruthy();
    expect(calls.at(-1)?.url).toContain("complexity=low");
  });

  it("does not show a failed read as an empty board, and loads again", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    renderTodos();
    expect(
      await screen.findByText("Die Aufgaben konnten nicht geladen werden."),
    ).toBeTruthy();
    expect(screen.queryByText(/Noch keine Aufgaben/)).toBeNull();
    stubTasks([task({ content: "Wieder da" })]);
    fireEvent.click(screen.getByRole("button", { name: "Neu laden" }));
    expect(await screen.findByText("Wieder da")).toBeTruthy();
  });

  it("shows the board in English", async () => {
    stubTasks([task({ content: "Write report", priority: "low" })]);
    renderTodos();
    await screen.findByText("Write report");
    act(() => chooseLanguage("en"));
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeTruthy();
    expect(within(lane("Open")).getByText("Write report")).toBeTruthy();
    expect(
      screen.getByLabelText("Change the column of “Write report”"),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Priority: Low" }).textContent,
    ).toBe("L");
  });

  it("shows the level of a card as a letter, not only as a colour", async () => {
    stubTasks([
      task({ content: "Mit Stufen", priority: "high", complexity: "low" }),
    ]);
    renderTodos();
    const priority = await screen.findByRole("button", {
      name: "Priorität: Hoch",
    });
    expect(priority.textContent).toBe("H");
    expect(
      screen.getByRole("button", { name: "Komplexität: Niedrig" }).textContent,
    ).toBe("N");
  });

  it("opens a task in a dialog that shows a change and returns the focus", async () => {
    const tasks = [task({ content: "Alter Text" })];
    stubTasks(tasks);
    renderTodos();
    const opener = await screen.findByRole("button", {
      name: "Eintrag öffnen",
    });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Aufgabe" });
    expect(await within(dialog).findByText("Alter Text")).toBeTruthy();

    tasks[0] = task({ content: "Neuer Text" });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Priorität festlegen" }),
    );
    expect(await within(dialog).findByText("Neuer Text")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Schließen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it("closes the dialog when its task leaves the list, and keeps it closed", async () => {
    const tasks = [task({ content: "Kurz da" })];
    stubTasks(tasks);
    renderTodos();
    fireEvent.click(
      await screen.findByRole("button", { name: "Eintrag öffnen" }),
    );
    const gone = tasks.splice(0);
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Eintrag löschen",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement?.className).toContain("todo-page");

    tasks.push(...gone);
    fireEvent.click(
      within(screen.getByRole("group", { name: "Priorität" })).getByRole(
        "button",
        { name: "Hoch" },
      ),
    );
    expect(await screen.findByText("Kurz da")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("moves a task with a drag to another lane, and writes nothing on its own lane", async () => {
    const calls = stubTasks([task({ id: "t1", content: "Ziehen" })]);
    // jsdom has no PointerEvent.
    vi.stubGlobal(
      "PointerEvent",
      class extends MouseEvent {
        readonly isPrimary = true;
      },
    );
    // jsdom has no layout: each lane is 100 px wide, side by side.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        const lanes = [...document.querySelectorAll("section")];
        const left =
          Math.max(
            0,
            lanes.findIndex((l) => l === this),
          ) * 100;
        return new DOMRect(left, 0, 100, 100);
      },
    );
    renderTodos();
    const drag = async (toX: number) => {
      const card = (await screen.findByText("Ziehen")).closest("li")!;
      fireEvent.pointerDown(card, {
        button: 0,
        clientX: 50,
        clientY: 50,
      });
      fireEvent.pointerMove(document, { clientX: 60, clientY: 50 });
      await new Promise((done) => setTimeout(done, 50));
      fireEvent.pointerMove(document, { clientX: toX, clientY: 50 });
      await new Promise((done) => setTimeout(done, 50));
      fireEvent.pointerUp(document, { clientX: toX, clientY: 50 });
      await new Promise((done) => setTimeout(done, 50));
    };
    const writes = () => calls.filter((c) => c.method === "PUT");

    await drag(62);
    expect(writes()).toEqual([]);
    await drag(150);
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          url: "/api/entries/t1",
          method: "PUT",
          body: { status: "ongoing" },
        },
      ]),
    );
  });
});
