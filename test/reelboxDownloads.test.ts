// id: ADR-0025
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = path.resolve(
  import.meta.dirname,
  "../scripts/reelbox-downloads.sh",
);

let home: string;

function folderFor(setting: string) {
  const run = spawnSync("sh", [script, setting], {
    encoding: "utf8",
    env: { ...process.env, HOME: home },
  });
  return { status: run.status, folder: run.stdout.trim(), message: run.stderr };
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-home-"));
  fs.mkdirSync(path.join(home, "My Downloads", "reelbox"), { recursive: true });
});

afterEach(() => fs.rmSync(home, { recursive: true }));

describe("the downloads folder of reelbox", () => {
  it("is in the data root when the setting is empty", () => {
    expect(folderFor("")).toEqual({ status: 0, folder: "", message: "" });
  });

  it("is the folder of the setting, with ~/ as the home folder", () => {
    const folder = path.join(home, "My Downloads", "reelbox");
    expect(folderFor("~/My Downloads/reelbox")).toMatchObject({ folder });
    expect(folderFor(folder)).toMatchObject({ status: 0, folder });
  });

  it("stops at a path that Podman cannot mount", () => {
    fs.mkdirSync(path.join(home, "a:b"));
    for (const [setting, reason] of [
      ["~/missing", "names no folder"],
      ["downloads", "must be an absolute path or start with ~/"],
      ["~/a:b", "must not contain a colon"],
      ["~/", "must be a folder that holds only downloads"],
      ["/", "must be a folder that holds only downloads"],
    ] as const) {
      const { status, folder, message } = folderFor(setting);
      expect({ status, folder }).toEqual({ status: 1, folder: "" });
      expect(message).toContain(`REELBOX_DOWNLOADS ${reason}`);
    }
  });
});
