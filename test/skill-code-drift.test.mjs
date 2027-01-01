// id: ADR-0006
// id: ADR-0001
// id: ADR-0009
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (...parts) => readFileSync(join(ROOT, ...parts), "utf8");

const apiDoc = read(".claude", "skills", "orgme-api", "SKILL.md");

describe("the orgme-api skill names every Express mount", () => {
  const indexSrc = read("server", "src", "index.ts");
  const mounts = [
    ...indexSrc.matchAll(/app\.use\(\s*["'](\/api\/[^"']+)["']/g),
  ].map((m) => m[1]);

  it("finds the mounts in server/src/index.ts", () => {
    expect(mounts).toContain("/api/entries");
  });

  it.each(mounts)("mount %s appears in the skill", (mount) => {
    expect(apiDoc).toContain(mount);
  });
});

describe(".nvmrc and engines.node name the same Node major", () => {
  it("matches the minimum major of engines.node", () => {
    const nvmMajor = parseInt(read(".nvmrc").trim().replace(/^v/i, ""), 10);
    const engines = JSON.parse(read("package.json")).engines?.node;
    const min = /^>=\s*(\d+)/.exec(engines ?? "");
    expect(Number.isNaN(nvmMajor)).toBe(false);
    expect(
      min,
      `engines.node must start with ">=MAJOR", got ${engines}`,
    ).not.toBeNull();
    expect(parseInt(min[1], 10)).toBe(nvmMajor);
  });
});
