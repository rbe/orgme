---
id: H-2027-01-02-design-skill-autosave
title: Name the rule for forms without a save button in the design skill
adrs: [ADR-2027-01-01-n4s]
skills: [r-plan, r-record, r-develop, r-review, r-release]
roadmap: []
proposals: []
---

# Name the rule for forms without a save button in the design skill

## Plan

The skill `design` names the rule that a form stores each change at once, and points to [ADR-2027-01-01-n4s](../adr/ADR-2027-01-01-n4s.md). Out of scope: the rule itself and the code, which do not change.

- size: small, because one skill file gets one list item and one id.

## Develop

- The section "Core views and the shell" has the item "Forms", and `related_adrs` has the id of the ADR.

## Review

- No check row applies, because no code changes.
- ADRs: the item says what [ADR-2027-01-01-n4s](../adr/ADR-2027-01-01-n4s.md) says, and adds no rule.
- plan: proven: the skill names the rule and points to the ADR, `make links-check` in `make lint`.
- regression: none, this change fixes no fault.
