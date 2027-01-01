// id: ADR-0025
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = path.resolve(import.meta.dirname, "../scripts/move-names.sh");

let home: string;
const at = (...parts: string[]) => path.join(home, ...parts);

function write(file: string, content: unknown, mode = 0o644): void {
  fs.mkdirSync(path.dirname(at(file)), { recursive: true });
  const text = typeof content === "string" ? content : JSON.stringify(content);
  fs.writeFileSync(at(file), text, { mode });
}

const readJson = (file: string) =>
  JSON.parse(fs.readFileSync(at(file), "utf8")) as Record<string, unknown>;

/** Each file below the home folder with its content and mode. */
function snapshot(): Record<string, string> {
  const files = fs.readdirSync(home, { recursive: true, encoding: "utf8" });
  return Object.fromEntries(
    files
      .filter((file) => fs.statSync(at(file)).isFile())
      .map((file) => [
        file,
        `${fs.statSync(at(file)).mode} ${fs.readFileSync(at(file), "utf8")}`,
      ]),
  );
}

function moveNames(env: Record<string, string> = {}) {
  const places = [
    `data-root=${at("root")}`,
    `data-root=${at("root")}`,
    `ai-settings=${at("config")}`,
    `ai-state=${at("state")}`,
    `launcher=${at("share")}`,
  ];
  const run = spawnSync("sh", [script, ...places], {
    encoding: "utf8",
    env: { ...process.env, MOVE_NODE_IMAGE: "", MOVE_APPLY: "", ...env },
  });
  return { status: run.status, out: run.stdout, err: run.stderr };
}

const apply = () => moveNames({ MOVE_APPLY: "1" });

beforeEach(() => {
  home = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "orgme-names-")),
  );
  write("root/subsystems.json", {
    subsystems: [
      { name: "dashboard" },
      { name: "reelbox" },
      { name: "odisee26", url: "https://127.0.0.1:8080/odisee" },
    ],
  });
  // OrgMe stores the switches as JSON text.
  write("root/settings.json", {
    name: "Alex",
    aiSubsystemTools: JSON.stringify({ ernaehrung: true, reelbox: false }),
  });
  write("root/dashboard/dashboard.md", "# Links\n");
  write("root/dashboard/token", "c0ffee\n", 0o600);
  write("root/ernaehrung/planer/persons.json", "[]");
  write("root/odisee26/deploy/demo.ott", "template");
  write("root/reelbox/token", "beef\n", 0o600);
  write(
    "config/settings.json",
    {
      local: null,
      cloudApps: { orgme: true, ernaehrung: true, odisee26: false },
    },
    0o600,
  );
  write("state/orgme-pod/clients/ernaehrung/token", "aa\n", 0o600);
  write("state/orgme-pod/clients/orgme/token", "bb\n", 0o600);
  write("state/ernaehrung-pod/clients/ernaehrung/token", "cc\n", 0o600);
  write("share/dashboard/dashboard.md", "# Own\n");
  write("share/ernaehrung/tagebuch.json", "{}");
  write("share/other/data", "x");
});

afterEach(() => fs.rmSync(home, { recursive: true }));

describe("the move of the stored data to the new names", () => {
  it("prints each step and changes nothing without MOVE_APPLY", () => {
    const before = snapshot();
    const { status, out } = moveNames();
    expect(status).toBe(0);
    expect(out).toContain(
      `would rename ${at("root/dashboard")} to ${at("root/bookmarks")}`,
    );
    expect(out.match(/^would /gm)).toHaveLength(11);
    expect(out).toContain("nothing was changed");
    expect(snapshot()).toEqual(before);
  });

  it("moves folders, tokens, the list, and the switches, and loses no file", () => {
    const before = snapshot();
    expect(apply()).toMatchObject({ status: 0, err: "" });
    expect(readJson("root/subsystems.json")).toEqual({
      subsystems: [
        { name: "bookmarks" },
        { name: "reelbox" },
        { name: "odisee", url: "https://127.0.0.1:8080/odisee" },
      ],
    });
    expect(readJson("root/settings.json")).toEqual({
      name: "Alex",
      aiSubsystemTools: JSON.stringify({ foodie: true, reelbox: false }),
    });
    expect(readJson("config/settings.json")).toEqual({
      local: null,
      cloudApps: { orgme: true, foodie: true, odisee: false },
    });
    expect(fs.statSync(at("config/settings.json")).mode & 0o777).toBe(0o600);
    const after = snapshot();
    const copies = [
      "root/subsystems.json",
      "root/settings.json",
      "config/settings.json",
    ];
    for (const file of copies)
      expect(after[`${file}.before-names`]).toBe(before[file]);
    const moved = {
      "root/dashboard/dashboard.md": "root/bookmarks/dashboard.md",
      "root/dashboard/token": "root/bookmarks/token",
      "root/ernaehrung/planer/persons.json": "root/foodie/planer/persons.json",
      "root/odisee26/deploy/demo.ott": "root/odisee/deploy/demo.ott",
      "root/reelbox/token": "root/reelbox/token",
      "state/orgme-pod/clients/ernaehrung/token":
        "state/orgme-pod/clients/foodie/token",
      "state/orgme-pod/clients/orgme/token":
        "state/orgme-pod/clients/orgme/token",
      "state/ernaehrung-pod/clients/ernaehrung/token":
        "state/foodie-pod/clients/foodie/token",
      "share/dashboard/dashboard.md": "share/bookmarks/dashboard.md",
      "share/ernaehrung/tagebuch.json": "share/foodie/tagebuch.json",
      "share/other/data": "share/other/data",
    };
    for (const [from, to] of Object.entries(moved))
      expect(after[to]).toBe(before[from]);
    expect(Object.keys(after)).toHaveLength(
      Object.keys(before).length + copies.length,
    );
  });

  it("finds nothing to do in a second run", () => {
    apply();
    const before = snapshot();
    const { status, out } = apply();
    expect(status).toBe(0);
    expect(out).toContain("nothing to do");
    expect(snapshot()).toEqual(before);
  });

  it("finishes the rest after a stop in the middle", () => {
    fs.renameSync(at("root/dashboard"), at("root/bookmarks"));
    expect(apply().status).toBe(0);
    expect(fs.existsSync(at("root/foodie/planer/persons.json"))).toBe(true);
  });

  it("finishes a file after a stop between its copy and its new text", () => {
    fs.copyFileSync(
      at("config/settings.json"),
      at("config/settings.json.before-names"),
    );
    write("config/settings.json.names-draft", '{ "cloud');
    const before = snapshot();
    expect(apply()).toMatchObject({ status: 0, err: "" });
    expect(readJson("config/settings.json").cloudApps).toHaveProperty("foodie");
    const after = snapshot();
    expect(after["config/settings.json.before-names"]).toBe(
      before["config/settings.json"],
    );
    expect(after).not.toHaveProperty("config/settings.json.names-draft");
  });

  it("changes nothing when a file is a link to another place", () => {
    write("elsewhere/list.json", { subsystems: [{ name: "dashboard" }] });
    fs.rmSync(at("root/subsystems.json"));
    fs.symlinkSync(at("elsewhere/list.json"), at("root/subsystems.json"));
    const before = snapshot();
    const { status, err } = apply();
    expect(status).toBe(1);
    expect(err).toContain("is a link");
    expect(snapshot()).toEqual(before);
  });

  it.each([
    ["an empty folder with the new name", "root/foodie/.keep", ""],
    [
      "a copy of an earlier run",
      "root/settings.json.before-names",
      "older text",
    ],
    [
      "a list with both names",
      "root/subsystems.json",
      { subsystems: [{ name: "dashboard" }, { name: "bookmarks" }] },
    ],
    ["a file that is no JSON", "config/settings.json", '{ "apiKey": "invented'],
  ])("changes nothing when it finds %s", (_case, file, content) => {
    write(file, content);
    const before = snapshot();
    const { status, err } = apply();
    expect(status).toBe(1);
    expect(err).toContain("problem: ");
    expect(err).toContain("nothing was changed");
    expect(err).not.toContain("invented");
    expect(snapshot()).toEqual(before);
  });

  it("names every problem at once", () => {
    write("root/bookmarks/x", "");
    write("share/foodie/x", "");
    expect(apply().err.match(/^problem: /gm)).toHaveLength(2);
  });

  it("leaves out a folder that does not exist", () => {
    fs.rmSync(at("share"), { recursive: true });
    const { status, out } = apply();
    expect(status).toBe(0);
    expect(out).toContain(`left out, no such folder: ${at("share")}`);
  });
});

describe("the move of the names in Podman", () => {
  // MOUNTS has one line for each running container, as podman inspect prints it.
  const fakePodman = [
    "#!/bin/sh",
    'case "$1" in',
    'ps) [ -z "$MOUNTS" ] || echo c0ffee ;;',
    'container) [ "$MOUNTS" != broken ] || exit 125; printf "%s\\n" "$MOUNTS" ;;',
    '*) for a in "$@"; do printf "%s\\n" "$a"; done ;;',
    "esac",
    "",
  ].join("\n");

  function inPodman(mounts: string[]) {
    write("bin/podman", fakePodman, 0o755);
    return moveNames({
      MOVE_NODE_IMAGE: "node:24",
      MOUNTS: mounts.join("\n"),
      PATH: `${at("bin")}:${process.env.PATH}`,
    });
  }

  it.each([
    ["the data root", "root"],
    ["the folder of one subsystem", "root/dashboard"],
    ["a checkout that holds the data root", ""],
    ["the folder of one client of the AI service", "state/orgme-pod/clients/x"],
    ["the folder of an old launcher", "share/ernaehrung"],
  ])("stops while a container runs that has %s", (_case, folder) => {
    const { status, err } = inPodman([
      "postgres|/var/lib/volume",
      `busy_name|/etc/hosts|${at(folder).replace(/\/$/, "")}`,
    ]);
    expect(status).toBe(1);
    expect(err).toContain("busy_name");
    expect(err).not.toContain("postgres");
  });

  it("stops when podman cannot show the running containers", () => {
    const { status, out, err } = inPodman(["broken"]);
    expect(status).toBe(1);
    expect(err).toContain("could not show the running containers");
    expect(out).not.toContain("move-names.mjs");
  });

  it("goes on beside a container that uses other folders", () => {
    const { status } = inPodman([
      `other|${at("share/other")}`,
      `near|${at("root-of-others")}`,
      "no-mounts",
    ]);
    expect(status).toBe(0);
  });

  it("mounts each folder once, under its own path, before the image", () => {
    const { status, out } = inPodman([]);
    expect(status).toBe(0);
    const args = out.trim().split("\n");
    const image = args.indexOf("node:24");
    const folders = ["root", "config", "state", "share"].map((f) => at(f));
    expect(args.slice(0, image).filter((a) => a.startsWith(home))).toEqual(
      folders.map((folder) => `${folder}:${folder}`),
    );
    expect(args.slice(image + 1)).toEqual([
      "node",
      "/scripts/move-names.mjs",
      `data-root=${at("root")}`,
      `ai-settings=${at("config")}`,
      `ai-state=${at("state")}`,
      `launcher=${at("share")}`,
    ]);
  });
});
