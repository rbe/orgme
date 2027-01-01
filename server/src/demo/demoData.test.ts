// id: ADR-0006
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getStore, initStore } from "../core/store.ts";
import { rebuildIndex } from "../journal/indexer.ts";
import { readSellers } from "../invoices/invoiceSellers.ts";
import { readSubsystemList } from "../subsystems/subsystemList.ts";
import { writeDemoData } from "./demoData.ts";
import { DEMO_MARKER_FILE, NotADemoFolderError } from "./demoFolder.ts";
import { DEMO_ENTITIES } from "./demoWorld.ts";

const TODAY = "2026-03-02";
let root: string;
let demo: string;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-demo-"));
  demo = path.join(root, "demo");
  writeDemoData(demo, TODAY);
  initStore(path.join(demo, "orgme"));
  rebuildIndex(path.join(demo, "orgme"));
});

afterAll(() => {
  getStore().flushPendingSave();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("the demo folder", () => {
  it("stays unchanged when it has files and no marker", () => {
    const own = path.join(root, "own");
    fs.mkdirSync(path.join(own, "orgme"), { recursive: true });
    fs.writeFileSync(path.join(own, "orgme", "note.md"), "mine");
    expect(() => writeDemoData(own, TODAY)).toThrow(NotADemoFolderError);
    expect(fs.readdirSync(own)).toEqual(["orgme"]);
    expect(fs.readFileSync(path.join(own, "orgme", "note.md"), "utf-8")).toBe(
      "mine",
    );
  });

  it("carries the marker and lists every subsystem", () => {
    expect(fs.existsSync(path.join(demo, DEMO_MARKER_FILE))).toBe(true);
    expect(readSubsystemList(path.join(demo, "orgme"))).toHaveLength(7);
  });
});

describe("the journal of the demo data", () => {
  it("links the entries to people and topics, before and after today", () => {
    const entries = getStore().queryEntries({});
    const dates = entries.map((e) => e.date);
    expect(dates.some((d) => d < TODAY)).toBe(true);
    expect(dates).toContain(TODAY);
    expect(dates.some((d) => d > TODAY)).toBe(true);
    const linked = entries.flatMap((e) =>
      getStore()
        .getEntryEntities(e.id)
        .map((x) => x.id),
    );
    for (const { id } of [DEMO_ENTITIES.tom, DEMO_ENTITIES.kitchen])
      expect(linked).toContain(id);
  });
});

describe("the invoices of the demo data", () => {
  it("have a sender for each tenant, one of them a small business", () => {
    const settings = JSON.parse(
      fs.readFileSync(path.join(demo, "orgme", "settings.json"), "utf-8"),
    ) as Record<string, string>;
    const store = { get: (key: string) => settings[key], set: () => {} };
    expect(
      readSellers(store).map((s) => [s.tenant, s.template, s.smallBusiness]),
    ).toEqual([
      [1, "demo-rechnung", false],
      [2, "demo-kleinunternehmer", true],
    ]);
  });
});
