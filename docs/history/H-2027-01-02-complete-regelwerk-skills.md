---
id: H-2027-01-02-complete-regelwerk-skills
title: Install the missing common skills
adrs: []
skills: [r-plan, r-develop, r-review, r-release]
roadmap: [W-2027-01-02-3m9]
proposals: []
---

# Install the missing common skills

## Plan

The project installs the four common skills that it lacks: `r-onboard`, `r-system-state-report`, `r-board-merge-report`, and `r-board-merge`. Out of scope: a run of these skills, and each other change of the project.

- Question: does orgme get them? The owner on 2027-01-02: "Also `orgme` diverges in that manner, need to fix?" and "Yes fix the seven small items."

- size: normal, because it installs files of a dependency.
- boundary: only `apm.yml`, `apm.lock.yaml`, and the installed skill folders. No code of the project uses them.

## Develop

`apm.yml` names the four skills, still at v0.53.0. `make apm ARGS='install --force'` installed them and wrote the lock file. The skill index does not change, because none of them is a check or a language skill.

- Decided: nothing without the owner.

## Review

Not invoked yet.
