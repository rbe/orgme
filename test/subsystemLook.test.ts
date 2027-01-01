// id: ADR-0026
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// OrgMe does not load base.css of @rbe/orgme-ui, because that file would also
// change the shell. It repeats the rules inside .subsystem-view instead. These
// tests find a copy that is old or not complete.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const COPY = "client/src/core/styles/fragments/orgme-subsystems.css";
const ORIGINAL = "node_modules/@rbe/orgme-ui/src/styles/base.css";
const SCOPE = ":where(.subsystem-view) ";
/** The rules of the whole page. The shell of OrgMe has its own. */
const PAGE_SELECTORS = ["*", "*::before", "*::after", "html", "body"];

type Rules = Map<string, string>;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

function collect(css: string, media: string, rules: Rules): void {
  for (const [, selectors = "", body = ""] of css.matchAll(
    /([^{}]+)\{([^{}]*)\}/g,
  )) {
    // A comma inside :not(…) does not end a selector.
    for (const selector of selectors.split(/,(?![^(]*\))/)) {
      rules.set(oneLine(`${media} ${selector}`), oneLine(body));
    }
  }
}

/** The declarations of each selector, with its media query in front. */
function rulesOf(file: string): Rules {
  const css = readFileSync(join(ROOT, file), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const media = /(@media[^{]*)\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
  const rules: Rules = new Map();
  for (const [, query = "", body = ""] of css.matchAll(media)) {
    collect(body, query, rules);
  }
  collect(css.replace(media, ""), "", rules);
  return rules;
}

describe("plain elements of a subsystem page", () => {
  it("have the same rules as in the design package", () => {
    const copy = [...rulesOf(COPY)]
      .filter(([selector]) => selector.includes(SCOPE))
      .map(([selector, body]) => [selector.replace(SCOPE, ""), body]);
    const original = [...rulesOf(ORIGINAL)].filter(
      ([selector]) => !PAGE_SELECTORS.includes(selector),
    );
    expect(original.length).toBeGreaterThan(20);
    expect(Object.fromEntries(copy)).toEqual(Object.fromEntries(original));
  });
});
