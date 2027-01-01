---
id: H-2027-01-01-new-subsystem-names
title: The subsystems have the names bookmarks, foodie, and odisee
adrs: [ADR-0006, ADR-0018, ADR-0022, ADR-0025, ADR-0026, ADR-0028, ADR-2026-12-19-pr2]
skills: [r-plan, r-develop, r-review, r-record, r-node, r-shell, r-api-design, r-security, r-privacy, r-ux-ui-design, r-observability, r-performance]
roadmap: []
proposals: []
---

# The subsystems have the names bookmarks, foodie, and odisee

## Plan

OrgMe names three subsystems `bookmarks`, `foodie`, and `odisee`. Before, they were `dashboard`, `ernaehrung`, and `odisee26`. The names change in the lists of the Makefile, the UI packages, the demo data, the invoice routes, the prompt of the assistant, the tests, and the documents. The command `make move-names` moves the stored data of the owner. The pins move to the versions that have the new names. Out of scope: the code of Odisee, the board file `dashboard.md`, and `rbe/ralfskills` in `apm.yml`.

- size: large, because more than 20 files change.
- boundary: `SUBSYSTEM_PORTS` of `@rbe/orgme-contract` owns the names, and `scripts/move-names.mjs` alone knows the old ones.
- plan review: read by the orchestrator. The command must look at every step before the first one, and it must refuse when a new folder exists, because an empty new folder would hide the old data.
- security: the command follows no link out of its folders and prints no content of a file, because a settings file can hold keys. The container of the command has no network.
- privacy: the command reads and writes only on this machine. The tests use invented data.
- ux-ui-design: the titles in the bar are Bookmarks and Foodie. The command first prints its steps, and `APPLY=1` runs them.
- api-design: the paths below `/api/subsystems/` change with the names. No alias of an old name stays.
- observability: the command prints each step, each problem, and the line that nothing was changed.
- performance: the command renames folders and copies only small settings files.

## Develop

The names changed with one search and replace, and each place was read after it. `make move-names` is new: `scripts/move-names.sh` finds the folders and stops while a container runs, and `scripts/move-names.mjs` plans and runs the steps. The language skills are `r-node` and `r-shell`.

- Decided: the command keeps the old text of each changed file as `<file>.before-names`. If wrong: the owner deletes three small files.
- Decided: the documents use the new names also where they tell about an earlier time. If wrong: a reader looks for the old name in the history of Git.
- Decided: a link with an old name in the text of a note or a chat stays as it is, and the README says so. If wrong: the owner changes the link by hand.
- Decided: with `TOOLS=host`, the command does not look for running containers, because there is no Podman. If wrong: a program that runs writes the old names again.

## Review

All six gates passed on this machine with `TOOLS=host` after the last edit, and no test was skipped. `make integration` runs nothing here. The image was not built here and the command did not run in Podman, because there is no Podman; the CI job `build` builds the image.

The command also ran with the demo data of the versions before the rename. The result has every file with the same bytes, and it has the same folders as the demo data of the new versions, except for Odisee, whose demo data had the old name at that time. A second run found nothing to do.

- security: no secret in the diff. The command refuses a settings file that is a link, and it prints no content of a file.
- privacy: no personal data in the diff. The tests and the demo data are invented.
- ux-ui-design: the titles in the bar are Bookmarks and Foodie.
- api-design: only the names below `/api/subsystems/` change.
- observability: the command names each step, each problem, and each container that stops it.
- performance: no data path changes.
- r-reviewer: nine findings in the first review and two in the second, all fixed: a stop between two steps of a file, the search for containers by their mounts, a link in place of a file, a podman that fails, and the steps in the README. The missing line `rule change:` stays open, because the owner has not written words about these rules. So the merge waits for the owner.
- regression: none, this change fixes no fault.
- plan: proven: the command, `test/moveNames.test.ts`.
- plan: proven: the UI packages and their titles, `uiPackages.test.ts`, `SubsystemPage.test.tsx`, and `SubsystemPage.foodie.test.tsx`.
- plan: proven: the invoice routes, `server/src/invoices/routes.test.ts`.
- plan: proven: an old name in `subsystems.json` is refused, `server/src/subsystems/subsystemList.test.ts`.
- plan: proven: no old name is left outside the command, its documents, and two history texts, `git grep` over the repository.

Left alone: `rbe/ralfskills` in `apm.yml`, the board file `dashboard.md`, and the images under the old names on GitHub.
