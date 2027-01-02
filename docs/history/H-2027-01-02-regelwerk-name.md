---
id: H-2027-01-02-regelwerk-name
title: Two ADRs use the new name Regelwerk
adrs: [ADR-0018, ADR-0025]
skills: [r-plan, r-develop, r-review, r-release, r-record]
roadmap: []
proposals: []
---

# Two ADRs use the new name Regelwerk

## Plan

The skill collection `rbe/ralfskills` has the new name `rbe/Regelwerk`, and GitHub answers with that name. [ADR-0018](../adr/ADR-0018.md) and [ADR-0025](../adr/ADR-0025.md) name it as something that exists today, so they use the new name. Out of scope: the rules themselves, and texts about the past.

- size: small, because one name in two lines changes.

## Develop

One name in `docs/adr/ADR-0018.md` and one in `docs/adr/ADR-0025.md` changed. No language skill was needed.

## Review

All six gates passed on this machine with `TOOLS=host` after the last edit, and no test was skipped.

- same rule: [ADR-0018](../adr/ADR-0018.md), [ADR-0025](../adr/ADR-0025.md): only the name of the skill collection differs.
- security: no check applies, only a name in a text changes.
- privacy: no personal data in the diff.
- ux-ui-design: no screen changes.
- api-design: no API changes.
- observability: no message changes.
- performance: no data path changes.
- r-reviewer: both rules are the same, no findings.
- regression: none, no code was wrong.
- plan: proven: both ADRs name Regelwerk, a search for the old name in `docs/` finds nothing else.
