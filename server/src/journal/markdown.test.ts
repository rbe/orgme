// id: ADR-0011
import { beforeEach, describe, expect, it } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import {
  readEntityFile,
  readJournalFile,
  updateEntityFile,
  upsertJournalEntry,
  writeEntityFile,
  writeJournalFile,
  type ParsedJournalEntry,
} from "./markdown.ts";
import { UnreadableDataFileError } from "../core/dataFile.ts";

/**
 * Markdown files are the source of truth (ADR-0011) and meant to be edited by
 * hand, so a write must keep what the parser does not model
 * (ORGME-MARKDOWN-ROUNDTRIP). Each case below lost content before the fix.
 */

function entry(
  id: string,
  content: string,
  extra: Partial<ParsedJournalEntry["meta"]> = {},
): ParsedJournalEntry {
  return {
    meta: { id, type: "note", time: "12:00", status: "open", ...extra },
    content,
  };
}

// id: ADR-2027-01-01-rs6
describe("the place and the length of an event in its heading", () => {
  it.each([
    "Bahnhof",
    "Café Ö, Haus 7 (Hof) 100%",
    'Raum "A" {id=x status=finished}\n## 10:00 {id=y}',
  ])("reads back %j", (location) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-place-"));
    const file = path.join(dir, "2026-09-20.md");
    const written = entry("e1", "Kino", {
      type: "event",
      duration: "90m",
      location,
    });
    upsertJournalEntry(file, "2026-09-20", written, {});
    const { entries } = readJournalFile(file);
    fs.rmSync(dir, { recursive: true, force: true });
    expect(entries).toHaveLength(1);
    expect(entries[0].meta).toMatchObject(written.meta);
  });
});

describe("journal day files keep what the parser does not model", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-markdown-"));
    file = path.join(dir, "2026-09-20.md");
  });

  it("keeps hand-written text above the first entry and frontmatter keys other than date and refs", () => {
    fs.writeFileSync(
      file,
      '---\ndate: "2026-09-20"\nmood: gut\n---\n\nHeute war ein guter Tag. Lange Notiz ohne Überschrift.\n',
    );

    upsertJournalEntry(file, "2026-09-20", entry("e1", "Neuer Eintrag"), {});

    const text = fs.readFileSync(file, "utf8");
    expect(text).toContain("mood: gut");
    expect(text).toContain("Heute war ein guter Tag.");
    const reread = readJournalFile(file);
    expect(reread.preamble).toBe(
      "Heute war ein guter Tag. Lange Notiz ohne Überschrift.",
    );
    expect(reread.entries.map((e) => e.content)).toEqual(["Neuer Eintrag"]);
  });

  it("keeps a horizontal rule inside an entry (old: the first --- was deleted)", () => {
    writeJournalFile(file, {
      date: "2026-09-20",
      refs: {},
      entries: [entry("e1", "Teil 1\n\n---\n\nTeil 2")],
    });

    const once = readJournalFile(file);
    writeJournalFile(file, once);

    expect(readJournalFile(file).entries[0]!.content).toBe(
      "Teil 1\n\n---\n\nTeil 2",
    );
  });

  it("still strips a trailing --- separator written between entries", () => {
    fs.writeFileSync(
      file,
      '---\ndate: "2026-09-20"\nrefs: {}\n---\n\n## 12:00 {id=e1 type=note status=open}\n\nerster\n\n---\n\n## 13:00 {id=e2 type=note status=open}\n\nzweiter\n',
    );
    expect(readJournalFile(file).entries.map((e) => e.content)).toEqual([
      "erster",
      "zweiter",
    ]);
  });

  it.each([
    [
      "a line that looks like an entry heading",
      "Kopie:\n## 10:30 {id=e9 type=task status=open}\n\nalter Text",
    ],
    [
      "an entry heading as its first line",
      "## 10:30 {id=e9 type=note status=open deleted=1}",
    ],
    ["an entry heading over two lines", "## 10:30 {id=e9\ntype=note}"],
    [
      "an escaped entry heading",
      "\\## 10:30 {id=e9 type=note}\n\\\\## 10:31 {x}",
    ],
    ["a heading without its brace, then ---", "## 10:30 {id=e9\n---"],
    [
      "an escaped heading below one without its brace",
      "## 10:30 {id=e9\n\\## 10:31 {x",
    ],
    ["many headings without a brace", "## 10:30 {x\n".repeat(3).trim()],
    ["a last line ---", "Teil 1\n---"],
    ["two last lines ---", "Teil 1\n\n---\n---"],
    ["only ---", "---"],
  ])("keeps a text with %s through two writes", (_, text) => {
    writeJournalFile(file, {
      date: "2026-09-20",
      refs: {},
      entries: [entry("e1", text), entry("e2", "danach")],
    });
    writeJournalFile(file, readJournalFile(file));

    expect(
      readJournalFile(file).entries.map((e) => [e.meta.id, e.content]),
    ).toEqual([
      ["e1", text],
      ["e2", "danach"],
    ]);
  });

  it("removes only the outer blanks of a text that starts with an escaped heading", () => {
    writeJournalFile(file, {
      date: "2026-09-20",
      refs: {},
      entries: [entry("e1", " \\## 10:30 {id=e9 type=note}\nx\n")],
    });
    expect(readJournalFile(file).entries.map((e) => e.content)).toEqual([
      "\\## 10:30 {id=e9 type=note}\nx",
    ]);
  });

  it.each(["---\nVorwort\n---", "---\nVorwort: [offen"])(
    "keeps a text above the first entry that starts with --- (%j)",
    (preamble) => {
      fs.writeFileSync(
        file,
        `---\ndate: "2026-09-20"\n---\n\n${preamble}\n\n## 12:00 {id=e1 type=note status=open}\n\nx\n`,
      );
      upsertJournalEntry(file, "2026-09-20", entry("e2", "neu"), {});
      const reread = readJournalFile(file);
      expect(reread.preamble).toBe(preamble);
      expect(reread.frontmatter).toEqual({ date: "2026-09-20", refs: {} });
      expect(reread.entries.map((e) => e.meta.id)).toEqual(["e1", "e2"]);
    },
  );

  it("round-trips an assignee whose name holds a space (old: `@Anna Maria` came back as `@Anna`)", () => {
    writeJournalFile(file, {
      date: "2026-09-20",
      refs: { "@Anna Maria": "a1", "@Bob": "b1" },
      entries: [
        entry("e1", "Abstimmen", { assigneeNames: ["@Anna Maria", "@Bob"] }),
      ],
    });

    const reread = readJournalFile(file);
    writeJournalFile(file, reread);

    expect(readJournalFile(file).entries[0]!.meta.assigneeNames).toEqual([
      "@Anna Maria",
      "@Bob",
    ]);
  });

  it("quotes a deadline or follow_up holding a space, so it cannot add a heading attribute (ORGME-JOURNAL-ATTR-INJECTION; old: `deleted=1` became an attribute)", () => {
    writeJournalFile(file, {
      date: "2026-09-20",
      refs: {},
      entries: [
        entry("a", "Eins", {
          deadline: "2026-10-01 deleted=1",
          follow_up: "2026-10-02 status=finished",
        }),
      ],
    });

    const meta = readJournalFile(file).entries[0].meta;
    expect(meta.deleted).toBe(false);
    expect(meta.status).toBe("open");
    expect(meta.deadline).toBe("2026-10-01 deleted=1");
    expect(meta.follow_up).toBe("2026-10-02 status=finished");
  });

  it("reads an unquoted YAML date as its date key, not as a Date object", () => {
    fs.writeFileSync(
      file,
      "---\ndate: 2026-09-01\n---\n\n## 10:00 {id=e1 type=note status=open}\n\nx\n",
    );
    expect(readJournalFile(file).date).toBe("2026-09-01");
  });

  it("keeps a section whose heading lost its closing brace, instead of dropping it", () => {
    fs.writeFileSync(
      file,
      '---\ndate: "2026-09-20"\nrefs: {}\n---\n\n## 12:00 {id=e1 type=note status=open}\n\nerster\n\n## 13:00 {id=e2 type=note\n\nzweiter ohne Klammer\n',
    );

    writeJournalFile(file, readJournalFile(file));

    expect(fs.readFileSync(file, "utf8")).toContain("zweiter ohne Klammer");
  });

  it("reports a frontmatter that is not valid YAML on every read, and never writes over it (old: the second read returned `{}`)", () => {
    const broken =
      '---\ndate: "2026-09-20"\nmood: [gut\n---\n\n## 12:00 {id=e1 type=note status=open}\n\nx\n';
    fs.writeFileSync(file, broken);

    expect(() => readJournalFile(file)).toThrow(UnreadableDataFileError);
    expect(() => readJournalFile(file)).toThrow(/ungültiger YAML-Kopf/);
    expect(() =>
      upsertJournalEntry(file, "2026-09-20", entry("e2", "neu"), {}),
    ).toThrow(UnreadableDataFileError);
    expect(fs.readFileSync(file, "utf8")).toBe(broken);
  });
});

describe("entity files keep their body and unknown keys", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-entity-md-"));
    file = path.join(dir, "clara.md");
  });

  it("merges a rename into the file, keeping the body and keys the app does not model", () => {
    fs.writeFileSync(
      file,
      '---\nid: clara\ntype: person\nname: Clara\naliases:\n  - CK\ncreated: "2026-09-01T10:00:00.000Z"\n---\n\n# Clara\n\nKennengelernt 2019. Mag keinen Koriander.\n',
    );

    expect(updateEntityFile(file, { name: "Clara K." })).toBe(true);

    const e = readEntityFile(file) as ReturnType<typeof readEntityFile> & {
      aliases?: string[];
    };
    expect(e.name).toBe("Clara K.");
    expect(e.aliases).toEqual(["CK"]);
    expect(e.created).toBe("2026-09-01T10:00:00.000Z");
    // Only the generated heading line follows the rename; the notes stay.
    expect(e.body).toBe(
      "# Clara K.\n\nKennengelernt 2019. Mag keinen Koriander.",
    );
  });

  it("lets a body that is only the generated heading follow the rename", () => {
    writeEntityFile(file, {
      id: "c",
      type: "person",
      name: "Clara",
      created: "2026-09-01T10:00:00.000Z",
    });

    updateEntityFile(file, { name: "Clara K." });

    expect(readEntityFile(file).body).toBe("# Clara K.");
  });

  it("leaves a body that does not start with the generated heading exactly as written", () => {
    fs.writeFileSync(
      file,
      "---\nid: c\ntype: person\nname: Clara\n---\n\nNotizen über Clara.\n",
    );

    updateEntityFile(file, { name: "Clara K." });

    expect(readEntityFile(file).body).toBe("Notizen über Clara.");
  });

  it("returns false and writes nothing for a file that does not exist", () => {
    expect(updateEntityFile(file, { deleted: true })).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
  });
});
