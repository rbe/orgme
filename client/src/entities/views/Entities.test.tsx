// id: ADR-0001 ADR-0025 ADR-0026
import { afterEach, describe, expect, it, vi } from "vitest";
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
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Entity, Entry } from "../../core/lib/api.ts";
import { EntityDetail } from "./EntityDetail.tsx";
import { EntityManager } from "./EntityManager.tsx";

/**
 * „Entitäten“ and the page of one entity use the design package. They have
 * German and English, and a state for an empty list and for a failed read.
 */

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const ANNA = {
  id: "p1",
  type: "person",
  name: "Anna",
  created_at: "2026-03-15",
} as Entity;

function entry(over: Partial<Entry>): Entry {
  return {
    id: "e",
    date: "2026-03-16",
    type: "note",
    content: "",
    status: "open",
    deleted: 0,
    entities: [],
    ...over,
  } as Entry;
}

const ENTRIES = [
  entry({ id: "e1", content: "Kaffee mit Anna", priority: "high" }),
  entry({ id: "e2", type: "task", content: "Anna anrufen" }),
  entry({ id: "e3", type: "task", content: "Buch", status: "finished" }),
];

const ANNA_COUNTED = {
  ...ANNA,
  counts: { entries: 140, openTasks: 90, finishedTasks: 30 },
};

type Call = { url: string; method: string; body?: unknown };
type Answer = (call: Call) => { status?: number; body: unknown };

function stubApi(answer: Answer): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const call = {
        url: String(input),
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);
      const { status = 200, body } = answer(call);
      return new Response(JSON.stringify(body), { status });
    }),
  );
  return calls;
}

const answerAnna: Answer = ({ url, method }) => {
  if (url.startsWith("/api/entries?")) {
    const type = new URLSearchParams(url.split("?")[1]).get("type");
    return { body: ENTRIES.filter((e) => !type || e.type === type) };
  }
  if (url === "/api/entities/p1") return { body: ANNA_COUNTED };
  if (method === "POST") return { body: ANNA };
  if (url.startsWith("/api/entities")) return { body: [ANNA] };
  return { body: {} };
};

function show(path: string) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/entities" element={<EntityManager />} />
          <Route path="/entity/:id" element={<EntityDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Entitäten", () => {
  it("starts in German, switches to English, and keeps the choice", async () => {
    stubApi(answerAnna);
    show("/entities");
    expect(screen.getByRole("heading", { name: "Entitäten" })).toBeTruthy();
    expect(await screen.findByText("15. März 2026")).toBeTruthy();

    act(() => chooseLanguage("en"));
    expect(screen.getByRole("heading", { name: "Entities" })).toBeTruthy();
    expect(screen.getByText("15 Mar 2026")).toBeTruthy();

    cleanup();
    show("/entity/p1");
    expect(await screen.findByText("Person, since 15 Mar 2026")).toBeTruthy();
  });

  it("opens an entity by a link and keeps the delete button beside it", async () => {
    stubApi(answerAnna);
    show("/entities");
    const link = await screen.findByRole("link", { name: /Anna/ });
    expect(within(link).queryByRole("button")).toBeNull();
    expect(screen.getByRole("button", { name: "Anna löschen" })).toBeTruthy();
    fireEvent.click(link);
    expect(
      await screen.findByRole("heading", { name: /^@ ?Anna$/ }),
    ).toBeTruthy();
  });

  it("deletes only after the question is confirmed", async () => {
    const calls = stubApi(answerAnna);
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    show("/entities");
    const button = await screen.findByRole("button", { name: "Anna löschen" });
    fireEvent.click(button);
    expect(confirm).toHaveBeenCalledWith("„Anna“ löschen?");
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    confirm.mockReturnValue(true);
    fireEvent.click(button);
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.method === "DELETE" && c.url === "/api/entities/p1",
        ),
      ).toBe(true),
    );
  });

  it("creates an entity with the chosen kind and opens its page", async () => {
    const calls = stubApi(answerAnna);
    show("/entities");
    fireEvent.click(screen.getByRole("button", { name: "Neue Entität" }));
    const dialog = screen.getByRole("dialog", { name: "Neue Entität" });
    const create = within(dialog).getByRole("button", { name: "Erstellen" });
    expect((create as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: " Anna " },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "@ Person" }));
    fireEvent.submit(dialog);
    expect(
      await screen.findByRole("heading", { name: /^@ ?Anna$/ }),
    ).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      name: "Anna",
      type: "person",
    });
  });

  it("tells an empty list from a list that did not load, and loads again", async () => {
    let failing = true;
    stubApi(() =>
      failing ? { status: 500, body: { error: "kaputt" } } : { body: [] },
    );
    show("/entities");
    expect(
      await screen.findByText("Die Entitäten konnten nicht geladen werden."),
    ).toBeTruthy();
    failing = false;
    fireEvent.click(screen.getByRole("button", { name: "Neu laden" }));
    expect(await screen.findByText(/^Noch keine Entitäten/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Personen" }));
    expect(
      await screen.findByText("Noch keine Entitäten dieser Art."),
    ).toBeTruthy();
  });
});

describe("the page of one entity", () => {
  it("shows the counts of the server, whichever tab is open", async () => {
    stubApi(answerAnna);
    show("/entity/p1");
    const count = (label: string) =>
      screen.getByText(label).parentElement?.querySelector("b")?.textContent;
    await screen.findByText("Kaffee mit Anna");
    expect(count("Gesamt")).toBe("140");

    fireEvent.click(screen.getByRole("tab", { name: "Notizen" }));
    await waitFor(() => expect(screen.queryByText("Anna anrufen")).toBeNull());
    expect(count("Gesamt")).toBe("140");
    expect(count("Offene Aufgaben")).toBe("90");
    expect(count("Erledigte Aufgaben")).toBe("30");
  });

  it("counts again after an entry is deleted", async () => {
    vi.stubGlobal(
      "confirm",
      vi.fn(() => true),
    );
    const calls = stubApi(answerAnna);
    const reads = () =>
      calls.filter((c) => c.method === "GET" && c.url === "/api/entities/p1");
    show("/entity/p1");
    await screen.findByText("Kaffee mit Anna");
    const before = reads().length;
    fireEvent.click(
      screen.getAllByRole("button", { name: "Eintrag löschen" })[0]!,
    );
    await waitFor(() => expect(reads().length).toBeGreaterThan(before));
  });

  it("says that the list holds only the newest 100 entries", async () => {
    const many = Array.from({ length: 100 }, (_, i) =>
      entry({ id: `m${i}`, content: `Eintrag ${i}` }),
    );
    stubApi((call) =>
      call.url.startsWith("/api/entries?")
        ? { body: call.url.includes("type=note") ? many.slice(1) : many }
        : answerAnna(call),
    );
    show("/entity/p1");
    const newest = "Hier stehen die neuesten 100.";
    expect(await screen.findByText(newest)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Notizen" }));
    await waitFor(() => expect(screen.queryByText(newest)).toBeNull());
  });

  it("does not store an empty name, and stores a new one", async () => {
    const calls = stubApi(answerAnna);
    show("/entity/p1");
    fireEvent.click(await screen.findByRole("button", { name: "Umbenennen" }));
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: "  " } });
    fireEvent.submit(name);
    expect(
      await screen.findByText("Noch nicht gespeichert: Der Name fehlt."),
    ).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);

    fireEvent.change(name, { target: { value: "Anna B." } });
    fireEvent.submit(name);
    await waitFor(() => expect(screen.queryByLabelText("Name")).toBeNull());
    expect(document.activeElement?.textContent).toBe("Umbenennen");
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
      name: "Anna B.",
    });
  });

  it("says that a tab is empty", async () => {
    stubApi((call) =>
      call.url.includes("type=note") ? { body: [] } : answerAnna(call),
    );
    show("/entity/p1");
    fireEvent.click(await screen.findByRole("tab", { name: "Notizen" }));
    expect(
      await screen.findByText("Noch keine Notizen, die @Anna erwähnen."),
    ).toBeTruthy();
  });

  it("says that the entries did not load", async () => {
    stubApi((call) =>
      call.url.startsWith("/api/entries?")
        ? { status: 500, body: { error: "kaputt" } }
        : answerAnna(call),
    );
    show("/entity/p1");
    expect(
      await screen.findByText("Die Einträge konnten nicht geladen werden."),
    ).toBeTruthy();
  });

  it("leads back to the list when the entity is gone", async () => {
    stubApi(() => ({ status: 404, body: { error: "Not found" } }));
    show("/entity/p1");
    expect(
      await screen.findByText(/^Die Entität konnte nicht geladen werden/),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Alle Entitäten" })).toBeTruthy();
  });

  it("shows the entry cards in the language of the page", async () => {
    chooseLanguage("en");
    stubApi(answerAnna);
    show("/entity/p1");
    expect(
      (await screen.findAllByRole("button", { name: "Delete entry" })).length,
    ).toBe(3);
    expect(screen.getByRole("button", { name: "Priority: High" })).toBeTruthy();
  });
});

describe("the persons of the subsystems", () => {
  const withLinked =
    (answer: { status?: number; body: unknown }, type = "person"): Answer =>
    (call) => {
      if (call.url.startsWith("/api/subsystems/persons")) return answer;
      if (call.url === "/api/entities/p1")
        return { body: { ...ANNA_COUNTED, type } };
      return answerAnna(call);
    };
  const ANNA_IN_APPS = [
    {
      subsystem: "foodie",
      title: "Anna",
      text: "Planer",
      href: "personen",
    },
    { subsystem: "erechnung", title: "Anna", text: "1 Rechnung", href: "" },
    { subsystem: "erechnung", title: "Anna B", text: "2 Rechnungen", href: "" },
  ];

  it("link to the page of each subsystem", async () => {
    const calls = stubApi(
      withLinked({ body: { persons: ANNA_IN_APPS, problems: [] } }),
    );
    show("/entity/p1");
    const list = await screen.findByRole("list", {
      name: "In den Subsystemen",
    });

    expect(
      within(list)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual([
      "/subsystems/foodie/personen",
      "/subsystems/erechnung/",
      "/subsystems/erechnung/",
    ]);
    expect(calls.map(({ url }) => url)).toContain(
      "/api/subsystems/persons?id=p1",
    );
  });

  it("have no section without a link, and none for a topic", async () => {
    stubApi(withLinked({ body: { persons: [], problems: [] } }));
    show("/entity/p1");
    await screen.findByText("Gesamt");
    expect(screen.queryByText("In den Subsystemen")).toBeNull();
    cleanup();

    const calls = stubApi(
      withLinked({ body: { persons: ANNA_IN_APPS, problems: [] } }, "topic"),
    );
    show("/entity/p1");
    await screen.findByText("Gesamt");
    expect(calls.some(({ url }) => url.includes("/subsystems/"))).toBe(false);
  });

  it("name a subsystem that answers wrong, and a failed read", async () => {
    stubApi(
      withLinked({
        body: {
          persons: [],
          problems: [{ subsystem: "foodie", detail: "Status 500." }],
        },
      }),
    );
    show("/entity/p1");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Status 500.",
    );
    cleanup();

    stubApi(withLinked({ status: 500, body: { error: "x" } }));
    show("/entity/p1");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Die verknüpften Personen der Subsysteme konnten nicht geladen werden.",
    );
  });
});
