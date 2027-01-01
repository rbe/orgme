// id: ADR-2027-01-01-rs6 ADR-2027-01-01-n4s
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Entry } from "../../core/lib/api.ts";
import { chooseLanguage } from "../../core/lib/language.ts";
import {
  clearWriteErrors,
  getWriteErrorState,
} from "../../core/lib/writeErrors.ts";
import { ENTRY_CARD_TEXTS } from "../lib/entryCardTexts.ts";
import { EntryCard } from "./EntryCard.tsx";

const EVENT: Entry = {
  id: "e1",
  date: "2027-03-04",
  time: "09:00",
  type: "event",
  content: "Zahnarzt",
  status: "open",
  priority: null,
  complexity: null,
  deadline: null,
  follow_up: null,
  repeat: null,
  duration: "90m",
  last_day: null,
  location: "Praxis Nord",
  deleted: 0,
  created_at: "",
  updated_at: "",
  file_path: "2027-03-04.md",
  entities: [],
};

beforeEach(() => chooseLanguage("de"));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Gives the shown card the entry as a refetch would. */
let reload: (next: Partial<Entry>) => void;

function show(over: Partial<Entry> = {}) {
  const puts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (init?.method === "PUT") puts.push(body);
      return Response.json({ ...EVENT, ...over, ...body.opened, ...body });
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const card = (entry: Entry) => (
    <QueryClientProvider client={qc}>
      <EntryCard entry={entry} />
    </QueryClientProvider>
  );
  const { rerender } = render(card({ ...EVENT, ...over }));
  reload = (next) => rerender(card({ ...EVENT, ...over, ...next }));
  return puts;
}

const edit = () =>
  fireEvent.click(screen.getByRole("button", { name: "Eintrag bearbeiten" }));

const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const wholeDays = () =>
  fireEvent.click(screen.getByRole("checkbox", { name: "Ganztägig" }));

const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

/** Lets a write that should not happen reach the server. */
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));

/** Closes the editor and gives the changes. Each write also names what the editor opened. */
async function stored(puts: Record<string, unknown>[]) {
  press("Fertig");
  await waitFor(() => expect(puts).toHaveLength(1));
  const { opened, ...changes } = puts[0];
  expect(Object.keys(opened as object).sort()).toEqual([
    "content",
    "date",
    "duration",
    "time",
  ]);
  return changes;
}

describe("the event on its card", () => {
  it("shows the time with its end and the place", () => {
    show();
    expect(screen.getByText("09:00–10:30")).toBeTruthy();
    expect(screen.getByText("Praxis Nord")).toBeTruthy();
  });

  it("shows whole days with the last day", () => {
    show({ duration: "3d", time: "00:00", last_day: "2027-03-06" });
    expect(screen.getByText("ganztägig, bis 6. März 2027")).toBeTruthy();
  });

  it("stays an event in the preview without a marker in the text", () => {
    show();
    edit();
    expect(screen.queryByText(/wird zu:/)).toBeNull();
  });
});

describe("the fields of an event", () => {
  it("sends nothing and closes when nothing changed", async () => {
    const puts = show();
    edit();
    press("Fertig");
    await settle();
    expect(puts).toEqual([]);
    expect(screen.queryByRole("button", { name: "Fertig" })).toBeNull();
  });

  it("sends the time and the length that changed", async () => {
    const puts = show();
    edit();
    change("Uhrzeit", "10:15");
    change("Länge in Minuten", "45");
    expect(await stored(puts)).toEqual({ time: "10:15", duration: "45m" });
  });

  it("sends nothing for a length that is not known", async () => {
    const puts = show({ duration: null });
    edit();
    expect(
      (screen.getByLabelText("Länge in Minuten") as HTMLInputElement).value,
    ).toBe("");
    press("Fertig");
    await settle();
    expect(puts).toEqual([]);
  });

  it("makes one whole day of an event", async () => {
    const puts = show();
    edit();
    wholeDays();
    expect(screen.queryByLabelText("Uhrzeit")).toBeNull();
    expect(await stored(puts)).toEqual({ duration: "1d" });
  });

  it("sends the number of whole days", async () => {
    const puts = show({ duration: "2d", time: "00:00" });
    edit();
    change("Anzahl Tage", "4");
    expect(await stored(puts)).toEqual({ duration: "4d" });
  });

  it("gives a former whole day 60 minutes", async () => {
    const puts = show({ duration: "2d", time: "00:00" });
    edit();
    wholeDays();
    expect(
      (screen.getByLabelText("Länge in Minuten") as HTMLInputElement).value,
    ).toBe("60");
    change("Uhrzeit", "08:00");
    expect(await stored(puts)).toEqual({ time: "08:00", duration: "60m" });
  });

  it("clears a known length that the owner empties", async () => {
    const puts = show();
    edit();
    change("Länge in Minuten", "");
    expect(await stored(puts)).toEqual({ duration: "" });
  });
});

describe("the open editor", () => {
  const content = () => screen.getByLabelText("Länge in Minuten");

  it("stores a change without a button, and stays open", async () => {
    const puts = show();
    edit();
    change("Länge in Minuten", "45");
    fireEvent.blur(content());
    expect(await screen.findByText("Gespeichert.")).toBeTruthy();
    expect(puts).toHaveLength(1);
    expect(content()).toBeTruthy();
  });

  it("names the answer of the last write in the next one", async () => {
    const puts = show();
    edit();
    change("Länge in Minuten", "45");
    fireEvent.blur(content());
    await screen.findByText("Gespeichert.");
    change("Uhrzeit", "10:15");
    press("Fertig");
    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts[1]).toMatchObject({
      time: "10:15",
      opened: { time: "09:00", duration: "45m" },
    });
    expect(puts[1]).not.toHaveProperty("duration");
  });

  it("does not take its own write for a change from elsewhere", async () => {
    show();
    edit();
    change("Länge in Minuten", "45");
    fireEvent.blur(content());
    await screen.findByText("Gespeichert.");
    reload({ duration: "45m" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("goes on from its own write when the answer got lost", async () => {
    show();
    edit();
    const puts: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method !== "PUT")
          return Response.json({ ...EVENT, duration: "45m" });
        puts.push(JSON.parse(String(init.body)));
        if (puts.length === 1) throw new TypeError("offline");
        return Response.json({ ...EVENT, duration: "50m" });
      }),
    );
    change("Länge in Minuten", "45");
    fireEvent.blur(content());
    await screen.findByText(/OrgMe hat nicht geantwortet/);
    reload({ duration: "45m" });
    expect(screen.queryByText(/inzwischen geändert/)).toBeNull();
    change("Länge in Minuten", "50");
    press("Fertig");
    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts[1]).toMatchObject({
      duration: "50m",
      opened: { duration: "45m" },
    });
  });

  it("asks before a link leaves a field that cannot be stored", async () => {
    show();
    edit();
    const ask = vi.fn(() => false);
    vi.stubGlobal("confirm", ask);
    const link = document.body.appendChild(document.createElement("a"));
    link.href = "/calendar";
    expect(fireEvent.click(link)).toBe(true);
    change("Uhrzeit", "");
    expect(fireEvent.click(link)).toBe(false);
    expect(ask).toHaveBeenCalledOnce();
    link.remove();
  });

  it("shows a failed write on the page when the editor is gone", async () => {
    clearWriteErrors();
    show();
    edit();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "kaputt" }, { status: 500 })),
    );
    change("Länge in Minuten", "45");
    cleanup();
    await waitFor(() =>
      expect(getWriteErrorState().entries.map((e) => e.message)).toEqual([
        "kaputt",
      ]),
    );
  });

  it("keeps the text when the write fails, and lets the owner close without it", async () => {
    show();
    edit();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "kaputt" }, { status: 500 })),
    );
    change("Länge in Minuten", "45");
    press("Fertig");
    expect((await screen.findByRole("alert")).textContent).toContain("kaputt");
    expect((content() as HTMLInputElement).value).toBe("45");
    press("Ohne Speichern schließen");
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Fertig" })).toBeNull(),
    );
  });
});

describe("a field that cannot be saved", () => {
  async function refused(
    puts: Record<string, unknown>[],
    label: string,
    message: string,
  ) {
    press("Fertig");
    await settle();
    expect(puts).toEqual([]);
    const input = screen.getByLabelText(label);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const id = input.getAttribute("aria-describedby")!;
    expect(document.getElementById(id)?.textContent).toBe(message);
  }

  it("is an empty time of a timed event", async () => {
    const puts = show();
    edit();
    change("Uhrzeit", "");
    await refused(puts, "Uhrzeit", "Bitte eine Uhrzeit eingeben.");
  });

  it.each(["0", "1.5", "-3"])("is the length %s", async (length) => {
    const puts = show();
    edit();
    change("Länge in Minuten", length);
    await refused(
      puts,
      "Länge in Minuten",
      "Bitte eine ganze Zahl ab 1 eingeben.",
    );
  });

  it("is text that the browser cannot read", async () => {
    const puts = show({ duration: null });
    edit();
    Object.defineProperty(
      screen.getByLabelText("Länge in Minuten"),
      "validity",
      { value: { badInput: true } },
    );
    // The value stays empty, so React tells only the input itself.
    fireEvent.input(screen.getByLabelText("Länge in Minuten"));
    await refused(
      puts,
      "Länge in Minuten",
      "Bitte eine ganze Zahl ab 1 eingeben.",
    );
  });
});

it("names a time as missing when the keyboard emptied it part by part", () => {
  show();
  edit();
  const time = screen.getByLabelText("Uhrzeit");
  let badInput = true;
  Object.defineProperty(time, "validity", { get: () => ({ badInput }) });
  fireEvent.input(time, { target: { value: "" } });
  const unreadable = ENTRY_CARD_TEXTS.de.timeUnreadable;
  expect(screen.getAllByText(unreadable, { exact: false })).not.toEqual([]);

  // The last key sends no input event in Chromium.
  badInput = false;
  fireEvent.keyUp(time, { key: "Backspace" });

  expect(screen.queryAllByText(unreadable, { exact: false })).toEqual([]);
});

describe("an entry that changed while the editor was open", () => {
  it.each<Partial<Entry>>([
    { content: "Zahnarzt Dr. Weiß" },
    { date: "2027-03-05" },
    { time: "11:00" },
    { duration: "30m" },
  ])("is not saved over: %o", async (next) => {
    const puts = show();
    edit();
    change("Länge in Minuten", "45");
    reload(next);
    expect(screen.getByRole("alert").textContent).toContain(
      "inzwischen geändert",
    );
    press("Fertig");
    await settle();
    expect(puts).toEqual([]);
    expect(
      (screen.getByLabelText("Länge in Minuten") as HTMLInputElement).value,
    ).toBe("45");
  });

  it("saves when another field of it changed", async () => {
    const puts = show();
    edit();
    change("Länge in Minuten", "45");
    reload({ priority: "high" });
    expect(await stored(puts)).toEqual({ duration: "45m" });
  });
});
