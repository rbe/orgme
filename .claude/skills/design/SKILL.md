---
name: "design"
description:
  "OrgMe design system — color tokens, typography, spacing, component catalog, accessibility ratios, UI
  list/detail conventions. Use when writing any JSX/TSX or styling."
related_adrs:
  - "0001"
  - "0009"
  - "0026"
  - "2026-12-31-3eg"
  - "2027-01-01-n4s"
---

# Design System

**Board:** the `r-record` skill says where an entry goes. A design-system decision goes to [ADR-2026-12-31-3eg](../../../docs/adr/ADR-2026-12-31-3eg.md). A UI gap left open is a row in `docs/roadmap/`.

## Core views and the shell

They have the look of the design package `@rbe/orgme-ui`. The page of the AI service in `/settings/ai` comes from `@rbe/orgme-ai/ui`, and OrgMe passes its language to it.

- **Frame:** wrap a view in `DesignView` (`client/src/core/components/DesignView.tsx`). It sets the class `design-view`, which gives plain elements their style. The shell sets the class on the sidebar, the header, the capture bar, the assistant, and the error messages, and not on the whole page.
- **Components:** take `PageHead`, `Btn`, `ChipGroup`, `Tabs`, `Card`, `Badge`, `KPI`, `Modal`, `EmptyState`, and `ErrorState` from `@rbe/orgme-ui`.
- **Colours:** CSS uses the variables of the package (`--fg`, `--surface`, `--line`, `--accent`, `--r`, …), never a hex value.
- **Height:** the page scrolls. A view whose lists scroll alone, such as the lanes of the todos, sets the class `design-view-fill` on the child of `DesignView`.
- **Texts:** each visible text stands in a `Texts` object in German and English, in `lib/` of the module. The component reads it with `useTexts` (`core/lib/language.ts`), and `language.test.ts` lists each object. A date gets the language as the second argument of `formatDate` and `relativeDate`. The one language switch stands in the header, on a phone in the drawer.
- **Forms:** a form that changes a stored record has no save button. It stores each change at once with `useAutosave` and shows its state with `SaveState`, both from `@rbe/orgme-ui`. [ADR-2027-01-01-n4s](../../../docs/adr/ADR-2027-01-01-n4s.md) has the rules.
- **Focus:** when a form or an editor closes, the focus goes back to the button that opened it.

## Pages of the subsystems

`SubsystemPage` gives each page the language, the margins, and the styles of plain elements (`.subsystem-view` in `orgme-subsystems.css`). Those rules are a copy of `base.css` of the package, and `test/subsystemLook.test.ts` compares them. A name of a subsystem comes from `subsystemTitle(name, language)`.

`test/themeTokens.test.ts` fails when a style reads a variable that nothing defines, because the browser then drops the declaration without a message.

## Typography

**Allowed fonts only** (self-hosted via `@fontsource/inter` / `@fontsource/jetbrains-mono`, latin subset — no external font requests; see ADR-2026-12-31-3eg):

- **Inter** 400/500/600/700 — all UI text, headings, buttons
- **JetBrains Mono** 400/500 — codes, times, uppercase labels

Do not use: IBM Plex Sans, IBM Plex Mono, Syne, DM Sans, DM Mono.

## Responsive breakpoints (normative)

The app has **one** breakpoint scale — do not invent per-module widths.

| Breakpoint | Query                       | What changes                                                                               |
| ---------- | --------------------------- | ------------------------------------------------------------------------------------------ |
| Phone      | `@media (max-width: 700px)` | Sidebar → off-canvas drawer; topbar wraps, filter pills scroll; interactive controls ≥40px |
| Tablet     | `@media (max-width: 900px)` | Multi-column card/KPI grids drop to one or two columns; no layout-mode change              |
| Desktop    | > 900px                     | Nothing — desktop density is the baseline and must stay unchanged                          |

- **Phone (`≤700px`)** is the only breakpoint that changes layout _mode_: the shell sidebar becomes an off-canvas drawer (`.shell-nav--open` + scrim, `inert` when closed), the topbar wraps with horizontally scrolling filter pills, and rows that cannot shrink (tab strips) become horizontal scroll containers instead of clipping.
- **Tablet (`≤900px`)** only reduces column counts.
- **Touch targets** in the phone breakpoint are **≥40px** effective height, bought with **padding**; type sizes stay on the scale above. The one exception is text **inputs**, which go to 16px because mobile Safari zooms the viewport when a focused input is smaller.
- **Above 900px nothing changes.** Desktop density is the baseline; a responsive change that alters the 1280px view is a bug.

Where the rules live: `core/styles/fragments/orgme-layout.css` (shell), `orgme-capture.css` (capture bar), and the CSS file of each view beside its own rules. The sidebar is 208px wide (`--rail-width` of the package) and 50px when collapsed.

## Accessibility

Text has a contrast of 4.5:1 or more on its ground, in light and in dark. `test/themeTokens.test.ts` computes the pairs from the package on each `make test`: the text colours on `--bg` and `--surface`, the badges of an entity, and a topic on the red ground of an overdue entry. A new pair of a text colour and a ground needs a line there.

`--side-i` (person) and `--side-a` (topic) are too light as small text on a tint. Mix 25% `--fg` into them, as `orgme-entity-badge.css` does.

For keyboard, focus, and ARIA norms see [ADR-2026-12-31-3eg](../../../docs/adr/ADR-2026-12-31-3eg.md) decision 6 and `r-ux-ui-design` (this skill covers visuals and layout only).
