// id: ADR-2027-01-01-rs6
import { describe, expect, it } from "vitest";
import { entryContentOf, eventTextOf, plainEventText } from "./eventText.ts";

describe("the text of an event", () => {
  it.each([
    ["event: Kino", "", { title: "Kino", notes: "" }],
    ["event: event: Kino", "", { title: "Kino", notes: "" }],
    [
      "Kino\n am  Abend",
      "a\r\nb\n\n",
      { title: "Kino am Abend", notes: "a\nb" },
    ],
    ["  ", "a", { title: "Ohne Titel", notes: "a" }],
  ])("%j is plain", (title, notes, plain) => {
    expect(plainEventText(title, notes)).toEqual(plain);
  });

  it.each(["", "event: Alt"])("reads back what it wrote over %j", (before) => {
    const text = { title: "Kino", notes: "Reihe 7\n\nPlatz 3" };
    expect(eventTextOf(entryContentOf(text, before))).toEqual(text);
  });
});
