// id: ADR-0026 ADR-2026-12-31-3eg
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Checks on how the client uses the theme in default.css. They run under Node
// rather than next to default.css because the client runner replaces every
// stylesheet with an empty string, `?raw` included.

const CLIENT_SRC = join(
  dirname(fileURLToPath(import.meta.url)),
  "../client/src",
);
const THEME = "core/styles/themes/default.css";

function read(file: string): string {
  return readFileSync(join(CLIENT_SRC, file), "utf8");
}

/** The declarations of one block, comments stripped. */
function declarations(css: string, selector: string): Map<string, string> {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const open = plain.indexOf(`${selector} {`);
  if (open < 0) throw new Error(`no ${selector} block`);
  const body = plain.slice(
    plain.indexOf("{", open) + 1,
    plain.indexOf("}", open),
  );
  return new Map(
    [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [
      m[1],
      m[2].trim(),
    ]),
  );
}

const PACKAGE_TOKENS = readFileSync(
  join(CLIENT_SRC, "../../node_modules/@rbe/orgme-ui/src/styles/tokens.css"),
  "utf8",
);

const defaultCss = () => declarations(read(THEME), ":root");

/** The variables of the design package and of default.css, in each theme. */
function themes(): Record<"light" | "dark", Map<string, string>> {
  const variables = (selector: string) =>
    new Map([...declarations(PACKAGE_TOKENS, selector), ...defaultCss()]);
  return {
    light: variables(":root"),
    dark: variables(':root[data-theme="dark"]'),
  };
}

function clientSources(): string[] {
  return readdirSync(CLIENT_SRC, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(css|tsx?)$/.test(f) && !/\.test\.tsx?$/.test(f))
    .sort();
}

// Families default.css owns. Local hooks (--fd-*, --j-*, …) belong to the
// rules that read them, mostly with a fallback, and are not checked here.
const THEME_FAMILIES = [
  "text",
  "duration",
  "ease",
  "focus",
  "syntax",
  "shadow",
];
const themeName = new RegExp(`^--(?:${THEME_FAMILIES.join("|")})-`);

describe("theme tokens", () => {
  // A var() naming a custom property that nothing defines fails silently: the
  // declaration becomes invalid at computed-value time and the element falls
  // back to inherited or initial values.
  it("defines every theme token the client reads through var()", () => {
    const defined = defaultCss();
    const files = clientSources();
    const missing: string[] = [];
    let checked = 0;
    for (const file of files) {
      const src = read(file);
      for (const m of src.matchAll(/var\(\s*(--[\w-]+)/g)) {
        if (!themeName.test(m[1])) continue;
        checked++;
        if (defined.has(m[1])) continue;
        const line = src.slice(0, m.index).split("\n").length;
        missing.push(`client/src/${file}:${line} ${m[1]}`);
      }
    }

    // Guard against a path or parser change that silently checks nothing.
    expect(files).toContain("core/styles/app.css");
    expect(checked).toBeGreaterThan(20);

    expect(missing).toEqual([]);
  });

  it("defines every variable that the styles and the components read", () => {
    const defined = themes().light;
    // A component or a rule may set a variable of its own, such as --lane.
    const isSetHere = (name: string) =>
      clientSources().some((file) =>
        new RegExp(`${name}(?:"[^\\n]*\\]|"?):`).test(read(file)),
      );
    const missing = clientSources().flatMap((file) =>
      [...read(file).matchAll(/var\(\s*(--[\w-]+)\s*\)/g)]
        .filter(([, name]) => !defined.has(name) && !isSetHere(name))
        .map(([, name]) => `${file} ${name}`),
    );
    expect(missing).toEqual([]);
  });
});

type Rgb = number[];

function rgb(value: string | undefined): Rgb {
  const hex = /^#([0-9a-f]{6})$/i.exec(value ?? "");
  if (!hex) throw new Error(`not a #rrggbb colour: ${value}`);
  return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16));
}

// color-mix(in srgb, a share, b), channel by channel. A mix with
// `transparent` laid over a ground comes to the same: `share` of a over it.
function mix(a: Rgb, share: number, b: Rgb): Rgb {
  return a.map((v, i) => share * v + (1 - share) * b[i]);
}

// WCAG 2 relative luminance and contrast ratio.
function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Text on ground, as the shell and the views use them.
const TEXT_PAIRS = [
  ["--fg", "--bg"],
  ["--muted", "--bg"],
  ["--muted", "--surface"],
  ["--muted", "--bad-soft"],
  ["--accent", "--surface"],
  ["--accent", "--accent-soft"],
  ["--surface", "--accent"],
  ["--bad", "--surface"],
  ["--bad", "--bad-soft"],
];

// ADR-0026 decision 9: the shell and the views have the colours of the
// design package.
describe("the colours of the client", () => {
  it("are no names of its own in default.css, except the colours of code", () => {
    const own = [...defaultCss()].filter(
      ([name, value]) =>
        /^(#|var\()/.test(value) && !name.startsWith("--syntax-"),
    );
    expect(own).toEqual([]);
  });

  it("read at 4.5:1 or more as text", () => {
    const below: string[] = [];
    for (const [theme, tokens] of Object.entries(themes()))
      for (const [text, ground] of TEXT_PAIRS) {
        const ratio = contrast(rgb(tokens.get(text)), rgb(tokens.get(ground)));
        if (ratio < 4.5)
          below.push(`${theme} ${text} on ${ground} ${ratio.toFixed(2)}:1`);
      }
    expect(below).toEqual([]);
  });
});

describe("a topic in the text of an overdue entry", () => {
  it("reads at 4.5:1 or more", () => {
    expect(read("core/styles/fragments/orgme-entry-card.css")).toContain(
      "color: color-mix(in srgb, var(--side-a) 75%, var(--fg));",
    );
    for (const tokens of Object.values(themes())) {
      const text = mix(
        rgb(tokens.get("--side-a")),
        0.75,
        rgb(tokens.get("--fg")),
      );
      expect(
        contrast(text, rgb(tokens.get("--bad-soft"))),
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});

/** The badges of an entity: the colour with ink, on 18% of that colour. */
describe("the badge of an entity", () => {
  it("reads at 4.5:1 or more on a card and on an error", () => {
    const badge = read("core/styles/fragments/orgme-entity-badge.css");
    const below: string[] = [];
    for (const [theme, tokens] of Object.entries(themes()))
      for (const name of ["--side-i", "--side-a"]) {
        expect(badge).toContain(
          `background: color-mix(in srgb, var(${name}) 18%,`,
        );
        expect(badge).toContain(
          ` color: color-mix(in srgb, var(${name}) 75%, var(--fg))`,
        );
        const colour = rgb(tokens.get(name));
        const text = mix(colour, 0.75, rgb(tokens.get("--fg")));
        for (const ground of ["--surface", "--bad-soft"]) {
          const ratio = contrast(
            text,
            mix(colour, 0.18, rgb(tokens.get(ground))),
          );
          if (ratio < 4.5)
            below.push(`${theme} ${name} on ${ground} ${ratio.toFixed(2)}:1`);
        }
      }
    expect(below).toEqual([]);
  });
});
