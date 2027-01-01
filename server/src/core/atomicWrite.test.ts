// id: ADR-0002
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { atomicWriteFileSync } from "./atomicWrite.ts";

describe("atomicWriteFileSync", () => {
  let tmpDir: string;
  let target: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-atomic-write-"));
    target = path.join(tmpDir, "example.json");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("writes a new file and its content round-trips", () => {
    atomicWriteFileSync(target, JSON.stringify({ a: 1 }, null, 2));
    expect(fs.existsSync(target)).toBe(true);
    expect(JSON.parse(fs.readFileSync(target, "utf8"))).toEqual({ a: 1 });
  });

  it("replaces existing content on a successful write", () => {
    atomicWriteFileSync(target, JSON.stringify({ a: 1 }));
    atomicWriteFileSync(target, JSON.stringify({ a: 2 }));
    expect(JSON.parse(fs.readFileSync(target, "utf8"))).toEqual({ a: 2 });
  });

  it("leaves the previous content intact when the rename fails", () => {
    atomicWriteFileSync(target, JSON.stringify({ a: "original" }));

    const renameSpy = vi.spyOn(fs, "renameSync").mockImplementationOnce(() => {
      throw new Error("simulated rename failure");
    });

    expect(() =>
      atomicWriteFileSync(target, JSON.stringify({ a: "new" })),
    ).toThrow("simulated rename failure");
    renameSpy.mockRestore();

    // Original file untouched.
    expect(JSON.parse(fs.readFileSync(target, "utf8"))).toEqual({
      a: "original",
    });
  });

  it("cleans up the temp file when the write fails", () => {
    atomicWriteFileSync(target, JSON.stringify({ a: "original" }));

    const writeSpy = vi
      .spyOn(fs, "writeFileSync")
      .mockImplementationOnce(() => {
        throw new Error("simulated write failure");
      });

    expect(() =>
      atomicWriteFileSync(target, JSON.stringify({ a: "new" })),
    ).toThrow("simulated write failure");
    writeSpy.mockRestore();

    expect(JSON.parse(fs.readFileSync(target, "utf8"))).toEqual({
      a: "original",
    });
    const leftovers = fs
      .readdirSync(tmpDir)
      .filter((f) => f !== path.basename(target));
    expect(leftovers).toEqual([]);
  });

  it("leaves no stray temp files behind after a successful write", () => {
    atomicWriteFileSync(target, JSON.stringify({ a: 1 }));
    const files = fs.readdirSync(tmpDir);
    expect(files).toEqual([path.basename(target)]);
  });

  it("a sequence of writes to the same target ends with valid, last-write-wins JSON", () => {
    for (let i = 0; i < 20; i++) {
      atomicWriteFileSync(target, JSON.stringify({ i }));
    }
    const final = JSON.parse(fs.readFileSync(target, "utf8"));
    expect(final).toEqual({ i: 19 });
    // No leftover temp files from any of the intermediate writes.
    expect(fs.readdirSync(tmpDir)).toEqual([path.basename(target)]);
  });

  it("never produces a temp filename that a *.json directory listing filter would match", () => {
    // Fail the rename once so the temp file is observable on disk.
    let capturedTmpName = "";
    const renameSpy = vi
      .spyOn(fs, "renameSync")
      .mockImplementationOnce((src) => {
        capturedTmpName = path.basename(src as string);
        throw new Error("simulated rename failure to inspect temp name");
      });
    expect(() => atomicWriteFileSync(target, "{}")).toThrow();
    renameSpy.mockRestore();

    expect(capturedTmpName).not.toMatch(/\.json$/);
    expect(capturedTmpName).not.toMatch(/\.md$/);
  });
});
