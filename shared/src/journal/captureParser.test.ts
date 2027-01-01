// id: ADR-0011
// id: ADR-2027-01-01-6ey
import { afterEach, describe, expect, it, vi } from "vitest";

import { getAutocompleteContext, parseCapture } from "./captureParser.ts";

/**
 * `resolveShortDate` reads the process clock (`new Date()`), so the weekday it
 * sees is pinned with fake timers. Noon local keeps the date unambiguous
 * regardless of the machine's zone.
 */
function onDay(dateKey: string, input: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${dateKey}T12:00:00`));
  try {
    return parseCapture(input);
  } finally {
    vi.useRealTimers();
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("parseCapture — `eow` shorthand", () => {
  // 2026-09-07 Mon … 2026-09-13 Sun; 2026-09-11 is a Friday.

  it("resolves to TODAY when today is already Friday", () => {
    // The code documents "next Friday (or today if already Friday)", but
    // `addDays(now, diff || 7)` turned the Friday `diff` of 0 into a full
    // week — the one day the comment singles out was the one it got wrong.
    expect(onDay("2026-09-11", "!eow Wochenbericht").deadline).toBe(
      "2026-09-11",
    );
    // Regression witness: what the `|| 7` produced.
    expect(onDay("2026-09-11", "!eow x").deadline).not.toBe("2026-09-18");
  });

  it("resolves to the coming Friday on Monday through Thursday", () => {
    expect(onDay("2026-09-07", "!eow x").deadline).toBe("2026-09-11"); // Mon
    expect(onDay("2026-09-08", "!eow x").deadline).toBe("2026-09-11"); // Tue
    expect(onDay("2026-09-09", "!eow x").deadline).toBe("2026-09-11"); // Wed
    expect(onDay("2026-09-10", "!eow x").deadline).toBe("2026-09-11"); // Thu
  });

  it("skips to next week's Friday on Saturday and Sunday", () => {
    expect(onDay("2026-09-12", "!eow x").deadline).toBe("2026-09-18"); // Sat
    expect(onDay("2026-09-13", "!eow x").deadline).toBe("2026-09-18"); // Sun
  });

  it("works the same behind the ~follow_up sigil", () => {
    expect(onDay("2026-09-11", "~eow Rückfrage").follow_up).toBe("2026-09-11");
  });
});

describe("parseCapture — the other date shorthands are untouched", () => {
  it("resolves today / tomorrow / +n / eom", () => {
    expect(onDay("2026-09-11", "!today x").deadline).toBe("2026-09-11");
    expect(onDay("2026-09-11", "!tod x").deadline).toBe("2026-09-11");
    expect(onDay("2026-09-11", "!tomorrow x").deadline).toBe("2026-09-12");
    expect(onDay("2026-09-11", "!tom x").deadline).toBe("2026-09-12");
    expect(onDay("2026-09-11", "!eom x").deadline).toBe("2026-09-30");
  });

  it("resolves the `+n` relative shorthand (ORGME-CAPTURE-RELPLUS)", () => {
    // This test used to pin the OPPOSITE, labelled as a pre-existing gap:
    // `RELATIVE_RE` in `resolveShortDate` was unreachable because the
    // extraction regex was `(ISO|\w+)` and `\w` does not match "+". The
    // shorthand was always meant to work, so the expectation flips.
    const parsed = onDay("2026-09-11", "!+3 Angebot nachfassen");
    expect(parsed.deadline).toBe("2026-09-14");
    expect(parsed.content).not.toContain("+3");
    expect(onDay("2026-09-11", "!+0 x").deadline).toBe("2026-09-11");
  });

  it("resolves `+n` behind the ~follow_up sigil too", () => {
    const parsed = onDay("2026-09-11", "Angebot nachfassen ~+7");
    expect(parsed.follow_up).toBe("2026-09-18");
    expect(parsed.content).not.toContain("+7");
  });

  it("keeps weekday names at 'next occurrence, never today'", () => {
    // Unlike `eow`, a bare weekday name documents `|| 7` behaviour: asking for
    // "fri" on a Friday means the NEXT one.
    expect(onDay("2026-09-11", "!fri x").deadline).toBe("2026-09-18");
    expect(onDay("2026-09-11", "!mon x").deadline).toBe("2026-09-14");
  });

  it("passes an explicit ISO date straight through", () => {
    expect(onDay("2026-09-11", "!2026-12-24 Geschenke").deadline).toBe(
      "2026-12-24",
    );
  });
});

describe("parseCapture — only real dates are consumed (ORGME-CAPTURE-RELPLUS)", () => {
  // The sigil matches any word, and it used to delete every one it matched
  // while storing the raw word as the date: `!dringend` removed "dringend"
  // from the note AND set `deadline: "dringend"`. A token that does not
  // resolve to a real date must now stay in the text and set nothing.

  it("leaves an unrecognised word in the note and sets no deadline", () => {
    const parsed = onDay("2026-09-11", "Wichtig !dringend erledigen");
    expect(parsed.deadline).toBeUndefined();
    expect(parsed.content).toContain("!dringend");
  });

  it("does the same behind ~ for follow-ups", () => {
    const parsed = onDay("2026-09-11", "Kunde ~bald anrufen");
    expect(parsed.follow_up).toBeUndefined();
    expect(parsed.content).toContain("~bald");
  });

  it("rejects an ISO-shaped string that is not a real day", () => {
    for (const bogus of ["2026-02-30", "2026-13-01", "2026-00-10"]) {
      const parsed = onDay("2026-09-11", `Termin !${bogus} prüfen`);
      expect(parsed.deadline).toBeUndefined();
      expect(parsed.content).toContain(`!${bogus}`);
    }
  });

  it("leaves a mid-word `!` alone", () => {
    const parsed = onDay("2026-09-11", "Achtung!wichtig");
    expect(parsed.deadline).toBeUndefined();
    expect(parsed.content).toBe("Achtung!wichtig");
  });

  it("consumes the real date and keeps the non-date when both appear", () => {
    const parsed = onDay("2026-09-11", "!dringend !fri Steuer");
    expect(parsed.deadline).toBe("2026-09-18");
    expect(parsed.content).toContain("!dringend");
    expect(parsed.content).not.toContain("!fri");
  });
});

/**
 * Every bare "high", "medium" and "low" anywhere in the text was taken as a
 * priority keyword and deleted, so "Low-Carb" became "-Carb"
 * (ORGME-CAPTURE-PRIORITY-WORDS). The bare word still works as the last
 * token, the old shorthand at the end of a line; `^` and `%` work anywhere.
 */
describe("ORGME-CAPTURE-PRIORITY-WORDS: a bare priority word counts only as the last token", () => {
  it("keeps priority words inside the text (old: `-Carb Rezepte`, priority low)", () => {
    const parsed = parseCapture("Low-Carb Rezepte für high protein suchen");
    expect(parsed.content).toBe("Low-Carb Rezepte für high protein suchen");
    expect(parsed.priority).toBeUndefined();
  });

  it("keeps a last token that only starts with a priority word", () => {
    const parsed = parseCapture("Rezepte Low-Carb");
    expect(parsed.content).toBe("Rezepte Low-Carb");
    expect(parsed.priority).toBeUndefined();
  });

  it("still reads a bare priority word at the end, also after a date", () => {
    expect(parseCapture("Bericht schreiben High")).toMatchObject({
      content: "Bericht schreiben",
      priority: "high",
    });
    expect(
      parseCapture("Met with @Alice !2026-04-01 ~2026-04-10 medium"),
    ).toMatchObject({
      content: "Met with @Alice",
      priority: "medium",
      deadline: "2026-04-01",
      follow_up: "2026-04-10",
    });
  });

  it("keeps a note that is only the word", () => {
    expect(parseCapture("Low")).toMatchObject({
      content: "Low",
      priority: undefined,
    });
  });

  it("lets an explicit ^ priority win over a trailing word, which stays text", () => {
    expect(parseCapture("^h Wasserstand prüfen: low")).toMatchObject({
      content: "Wasserstand prüfen: low",
      priority: "high",
    });
  });

  it("still reads ^ and % anywhere in the text", () => {
    expect(parseCapture("Plan ^l erstellen %h")).toMatchObject({
      content: "Plan erstellen",
      priority: "low",
      complexity: "high",
    });
  });
});

/**
 * Mentions matched `[\w-]+`, and `\w` is ASCII only: `@Jürgen` was read as
 * `@J` and `#Küche` as `#K` (ORGME-MENTION-UNICODE).
 */
describe("ORGME-MENTION-UNICODE: mentions take letters and digits of any script", () => {
  it("reads names with umlauts and ß whole (old: `J`, `K`, `Gro`)", () => {
    const parsed = parseCapture(
      "Treffen mit @Jürgen in der #Küche und @Groß_2 #Ärger-Liste",
    );
    expect(parsed.mentionNames).toEqual([
      "Jürgen",
      "Küche",
      "Groß_2",
      "Ärger-Liste",
    ]);
    expect(parsed.mentionSigils).toEqual(["@", "#", "@", "#"]);
  });

  it("autocompletes a partial name with an umlaut (old: no context after `ü`)", () => {
    const input = "Anruf @Jü";
    expect(getAutocompleteContext(input, input.length)).toEqual({
      sigil: "@",
      query: "Jü",
      start: 6,
    });
  });
});

describe("parseCapture with a repetition", () => {
  it.each([
    ["Pay rent !monthly", "1m"],
    ["Blumen gießen !wöchentlich", "1w"],
    ["Blumen gießen !täglich", "1d"],
    ["Trash !2w", "2w"],
  ])("makes a task of %s and takes the marker out", (text, repeat) => {
    const parsed = parseCapture(text);
    expect(parsed).toMatchObject({ type: "task", repeat });
    expect(parsed.content).not.toContain("!");
  });

  it("reads a repetition and a deadline together", () => {
    expect(parseCapture("Pay rent !monthly !2027-02-01")).toMatchObject({
      content: "Pay rent",
      repeat: "1m",
      deadline: "2027-02-01",
    });
  });

  it("keeps a phrase in the text and leaves the type to the server", () => {
    expect(parseCapture("pay rent every month")).toMatchObject({
      content: "pay rent every month",
      type: "note",
      repeat: "1m",
    });
  });

  it("gives an event no repetition and keeps its text", () => {
    const parsed = parseCapture("event: choir !weekly every week");
    expect(parsed.type).toBe("event");
    expect(parsed.repeat).toBeUndefined();
    expect(parsed.content).toBe("event: choir !weekly every week");
  });

  it.each([
    "!weekly event: choir",
    "!2027-02-01 event: choir !weekly",
    "%(low,high) event: choir !weekly",
  ])("keeps the marker of the event %s", (text) => {
    expect(parseCapture(text)).toMatchObject({ type: "event" });
    expect(parseCapture(text).repeat).toBeUndefined();
    expect(parseCapture(text).content).toBe("event: choir !weekly");
  });

  it("reads a repetition before a task marker", () => {
    expect(parseCapture("!weekly todo: trash")).toMatchObject({
      type: "task",
      repeat: "1w",
    });
  });
});
