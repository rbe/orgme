// id: ADR-0026
import { describe, expect, it } from "vitest";
import type { Entry } from "../../core/lib/api.ts";
import { noteGroups } from "./noteGroups.ts";

function note(id: string, date: string, ...topics: string[]): Entry {
  return {
    id,
    date,
    entities: topics.map((name) => ({ id: name, name, type: "topic" })),
  } as unknown as Entry;
}

describe("noteGroups", () => {
  it("puts the topic with the newest note first and notes without a topic last", () => {
    const groups = noteGroups([
      note("a", "2026-03-01", "Haus"),
      note("b", "2026-03-09"),
      note("c", "2026-03-05", "Garten", "Haus"),
      note("d", "2026-03-07", "Garten"),
    ]);
    expect(
      groups.map((g) => [g.topic?.name ?? null, g.notes.map((n) => n.id)]),
    ).toEqual([
      ["Garten", ["d", "c"]],
      ["Haus", ["c", "a"]],
      [null, ["b"]],
    ]);
  });

  it("has no group without a note", () => {
    expect(noteGroups([])).toEqual([]);
  });
});
