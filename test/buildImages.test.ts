// id: ADR-0025
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = path.resolve(import.meta.dirname, "../scripts/build-images.sh");

/** Writes one line for each call. A checkout with the file `broken` fails its build. */
const fakeMake = [
  "#!/bin/sh",
  'echo "$(basename "$3") $4 ${MAKEFLAGS:-}${ONLY:-}" >> "$MAKE_CALLS"',
  'test "$4" != build || test ! -f "$3/broken"',
  "",
].join("\n");

let root: string;
let checkouts: string;
let calls: string;

function git(folder: string, ...args: string[]): string {
  return execFileSync("git", ["-C", folder, ...args], { encoding: "utf8" });
}

function commitFile(folder: string, name: string): void {
  fs.writeFileSync(path.join(folder, name), name);
  git(folder, "add", name);
  const author = ["-c", "user.name=Test", "-c", "user.email=test@example.org"];
  git(folder, ...author, "commit", "-qm", name);
}

/** A checkout of the remote `origins/<name>`. */
function makeCheckout(name: string, branch = "main"): string {
  const origin = path.join(root, "origins", name);
  fs.mkdirSync(origin, { recursive: true });
  git(origin, "init", "-q", "-b", branch);
  commitFile(origin, "Makefile");
  const checkout = path.join(checkouts, name);
  execFileSync("git", ["clone", "-q", origin, checkout]);
  return checkout;
}

function buildImages(names: string[], env: Record<string, string> = {}) {
  const run = spawnSync("sh", [script, ...names], {
    encoding: "utf8",
    env: {
      ...process.env,
      IMAGES_CHECKOUTS: checkouts,
      IMAGES_MAKE: path.join(root, "make"),
      MAKE_CALLS: calls,
      ...env,
    },
  });
  return { status: run.status, report: run.stdout.split("\nimages:\n")[1] };
}

function makeCalls(): string[] {
  if (!fs.existsSync(calls)) return [];
  const lines = fs.readFileSync(calls, "utf8").trim().split("\n");
  return lines.map((line) => line.trim());
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-images-"));
  checkouts = path.join(root, "checkouts");
  calls = path.join(root, "calls");
  fs.mkdirSync(checkouts);
  fs.writeFileSync(path.join(root, "make"), fakeMake, { mode: 0o755 });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("make images", () => {
  it("builds each checkout in order and names its commit", () => {
    const first = makeCheckout("orgme-ai");
    makeCheckout("orgme");
    const { status, report } = buildImages(["orgme-ai", "orgme"], {
      MAKEFLAGS: "n",
      ONLY: "orgme-ai orgme",
    });
    expect(status).toBe(0);
    expect(makeCalls()).toEqual([
      "orgme-ai build",
      "orgme-ai image",
      "orgme build",
      "orgme image",
    ]);
    const commit = git(first, "log", "-1", "--format=%h").trim();
    expect(report).toContain(`built     orgme-ai: main, commit ${commit} of `);
  });

  it("goes on after a failed build and fails at the end", () => {
    fs.writeFileSync(path.join(makeCheckout("reelbox"), "broken"), "");
    makeCheckout("orgme");
    const { status, report } = buildImages(["reelbox", "orgme"]);
    expect(status).toBe(1);
    expect(report).toContain("failed    reelbox: main, commit ");
    expect(report).toContain("built     orgme: main, commit ");
    expect(makeCalls()).not.toContain("reelbox image");
  });

  it("leaves out a missing checkout, and fails when the owner named it", () => {
    const missing = `there is no checkout in ${checkouts}/reelbox`;
    const all = buildImages(["reelbox"]);
    expect(all.status).toBe(0);
    expect(all.report).toContain(`left out  reelbox: ${missing}`);
    const named = buildImages(["reelbox"], { IMAGES_ONLY: "1" });
    expect(named.status).toBe(1);
    expect(named.report).toContain(`failed    reelbox: ${missing}`);
  });

  it("takes a folder without Git for no checkout", () => {
    fs.mkdirSync(path.join(checkouts, "reelbox"));
    fs.writeFileSync(path.join(checkouts, "reelbox/Makefile"), "");
    const { report } = buildImages(["reelbox"]);
    expect(report).toContain("left out  reelbox: there is no checkout in");
    expect(makeCalls()).toEqual([]);
  });

  it("finds its own checkout in another folder", () => {
    const own = path.join(root, "elsewhere", "orgme");
    fs.mkdirSync(path.dirname(own));
    fs.renameSync(makeCheckout("orgme"), own);
    const { report } = buildImages(["orgme"], { IMAGES_OWN: own });
    expect(report).toContain("built     orgme: main, commit ");
  });

  it("builds without a pull when nobody asked for one", () => {
    const checkout = makeCheckout("dashboard");
    commitFile(path.join(root, "origins/dashboard"), "news");
    buildImages(["dashboard"]);
    expect(fs.existsSync(path.join(checkout, "news"))).toBe(false);
  });

  it("pulls the default branch of the remote, whatever its name is", () => {
    const checkout = makeCheckout("dashboard", "master");
    commitFile(path.join(root, "origins/dashboard"), "news");
    const { status, report } = buildImages(["dashboard"], { IMAGES_PULL: "1" });
    expect(status).toBe(0);
    expect(fs.existsSync(path.join(checkout, "news"))).toBe(true);
    expect(report).toContain("built     dashboard: master, commit ");
    expect(report).not.toContain("not pulled");
  });

  it("does not pull into another branch or into open changes", () => {
    const branch = makeCheckout("dashboard");
    git(branch, "checkout", "-q", "-b", "slice");
    const changed = makeCheckout("reelbox");
    const makefile = path.join(changed, "Makefile");
    fs.writeFileSync(makefile, "changed");
    commitFile(path.join(root, "origins/reelbox"), "news");
    const { status, report } = buildImages(["dashboard", "reelbox"], {
      IMAGES_PULL: "1",
    });
    expect(status).toBe(0);
    expect(report).toContain("not pulled: it is not on main");
    expect(report).toContain("with open changes, not pulled");
    expect(fs.readFileSync(makefile, "utf8")).toBe("changed");
    expect(fs.existsSync(path.join(changed, "news"))).toBe(false);
  });

  it("builds no old state when the pull fails", () => {
    makeCheckout("dashboard");
    const origin = path.join(root, "origins/dashboard");
    fs.renameSync(origin, `${origin}-gone`);
    const { status, report } = buildImages(["dashboard"], { IMAGES_PULL: "1" });
    expect(status).toBe(1);
    expect(report).toContain(
      "failed    dashboard: git could not pull, so the image was not built",
    );
    expect(makeCalls()).toEqual([]);
  });
});
