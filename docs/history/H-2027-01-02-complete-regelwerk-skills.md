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

- `make gates` passed on this machine: editorconfig, format, lint, test, integration, and coverage. Skipped tests: 0 in `test`, unknown in `integration`, which has no tests here. The run used the image `node:24-bookworm`, because this machine cannot reach the Debian packages. CI runs the gates with the image of the `Makefile`.
- `make links-check` and `make ids` passed.
- security: no secret, no new input, and no new command in the diff.
- privacy: no personal data in the diff.
- ux-ui-design: does not apply, no screen changed.
- api-design: does not apply, no route and no export changed.
- observability: does not apply, no program text changed.
- performance: does not apply, no data is read.
- finding: none. The agent `r-reviewer` compared each installed file with v0.53.0.
- left alone: nothing.
- plan: proven: the four skills are installed, `make apm` wrote them and `git status` shows the four new folders.
- regression: none, this change fixes no fault.
