// id: ADR-0002
import { beforeEach, describe, expect, it } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import {
  UnreadableDataFileError,
  displayPathOf,
  isJsonArray,
  isJsonObject,
  readJsonFile,
  writeJsonFile,
} from "./dataFile.ts";

/**
 * The storage rule every JSON data file follows (ORGME-UNREADABLE-OVERWRITE):
 * missing is empty, unparseable is an error, and an unparseable file is never
 * replaced. Each store is also tested through its own routes; this pins the
 * helper those stores share.
 */
describe("core/dataFile", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-datafile-"));
    file = path.join(dir, "tx_2026-03.json");
  });

  it("reads a missing file as the caller's empty value", () => {
    expect(readJsonFile(file, [], isJsonArray)).toEqual([]);
  });

  it("reads a file whose parent path is a file as missing (ENOTDIR)", () => {
    const blocked = path.join(dir, "not-a-dir");
    fs.writeFileSync(blocked, "x");
    expect(readJsonFile(path.join(blocked, "a.json"), [], isJsonArray)).toEqual(
      [],
    );
  });

  it("returns the parsed content of a readable file", () => {
    fs.writeFileSync(file, '[{"txId":"a"}]');
    expect(readJsonFile(file, [], isJsonArray)).toEqual([{ txId: "a" }]);
  });

  it("throws a German error naming folder and file — never the absolute path — for invalid JSON", () => {
    fs.writeFileSync(file, '[{"txId":"a"},]');
    let err: unknown;
    try {
      readJsonFile(file, [], isJsonArray);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(UnreadableDataFileError);
    const { message, status, expose } = err as UnreadableDataFileError;
    expect(message).toBe(
      `Die Datei ${path.basename(dir)}/tx_2026-03.json ist beschädigt (kein gültiges JSON) und wurde nicht verändert — bitte reparieren oder aus einer Sicherung wiederherstellen`,
    );
    expect(message).not.toContain(os.tmpdir());
    expect(status).toBe(500);
    expect(expose).toBe(true);
    // The parse error, which quotes the file, is kept for the log only.
    expect((err as Error).cause).toBeInstanceOf(SyntaxError);
  });

  it("throws for valid JSON of the wrong shape", () => {
    fs.writeFileSync(file, '{"txId":"a"}');
    expect(() => readJsonFile(file, [], isJsonArray)).toThrow(
      /hat einen unerwarteten Inhalt/,
    );
    fs.writeFileSync(file, "[]");
    expect(() => readJsonFile(file, undefined, isJsonObject)).toThrow(
      UnreadableDataFileError,
    );
  });

  it("treats other read failures as internal errors that name the path for the log, not as damage", () => {
    fs.mkdirSync(file); // a directory where the file belongs
    let err: unknown;
    try {
      readJsonFile(file, [], isJsonArray);
    } catch (e) {
      err = e;
    }
    expect(err).not.toBeInstanceOf(UnreadableDataFileError);
    expect((err as Error).message).toBe(`Cannot read ${file}`);
  });

  it("writes atomically over a readable or missing file", () => {
    writeJsonFile(file, [1], isJsonArray);
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual([1]);
    writeJsonFile(file, [1, 2], isJsonArray);
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual([1, 2]);
    expect(fs.readdirSync(dir)).toEqual(["tx_2026-03.json"]);
  });

  it("refuses to replace an unreadable file, which keeps every byte", () => {
    const broken = '[{"txId":"a"},\n]';
    fs.writeFileSync(file, broken);
    expect(() => writeJsonFile(file, [], isJsonArray)).toThrow(
      UnreadableDataFileError,
    );
    expect(fs.readFileSync(file, "utf8")).toBe(broken);
    expect(fs.readdirSync(dir)).toEqual(["tx_2026-03.json"]);
  });

  it("displays a path as its folder and file name", () => {
    expect(displayPathOf("/home/owner/Documents/OrgMe/settings.json")).toBe(
      "OrgMe/settings.json",
    );
  });
});
