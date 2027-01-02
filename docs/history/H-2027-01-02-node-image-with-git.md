---
id: H-2027-01-02-node-image-with-git
title: Run the tests in a Node image that holds Git
adrs: []
skills: [r-plan, r-develop, r-review, r-shell, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: [W-2027-01-02-8vn]
proposals: []
---

# Run the tests in a Node image that holds Git

## Plan

`make test` and `make coverage` use the Git of the full image `node:24-bookworm` and install nothing. Out of scope: the base image of the shipped image, the user of the container, and the other points of the Regelwerk report.

- size: small, because the change touches the Makefile and one document, with fewer than 50 lines.
- `NODE_IMAGE` also runs `npm ci`, the build, lint, format, and `make move-names`. The Containerfile names its own base image `node:24-bookworm-slim` and does not read `NODE_IMAGE`.
- Declined: the full image only for `make test` and `make coverage`, because the job `test` would then load two Node images.
- Cost: the jobs `setup` and `build` now load the full image, which is larger than the slim one. The job `build` also loads the slim one for the Containerfile.

## Develop

- `NODE_IMAGE` is now `NODE_DEPS_IMAGE` of `r-node`, the full image. `NODE_GIT` only allows the folder `/work`. The dev targets lost their own image setting, because it is now the same image.
- shell: the language skill for the Makefile.
- Decided: nothing without the owner.
- No version change, because the shipped image stays the same.

`r-review` runs the gates.

## Review

- Gates: `make editorconfig`, `make format`, `make lint`, `make test`, and `make coverage` passed in Podman, with no skipped test. `make integration` is `true`, because the repository has no integration test.
- security: no secret, no listener, no input. The tests download no package any more.
- privacy: no personal data.
- ux-ui-design: does not apply, no screen.
- api-design: not HTTP, not a module.
- observability: no program message changed.
- performance: no claim about time. The CI log of the job `test` on `main` (run 53275972827) has 212 lines of package installs. The new logs of `make test` and `make coverage` have none.
- The agent `r-reviewer` read the diff. Its one finding was the missing cost of the larger image, now in the Plan section. It found no way in which the shipped image gets another base, user, or file list.
- plan: proven: `make test` and `make coverage` use the Git of the full image and install nothing, `make gates` and `build/logs/test.log`.
- plan: proven: the base image of the shipped image stays, `Containerfile` is not in the diff and names the slim image.
- regression: none, this change fixes no fault.
- Left alone: the other points of the Regelwerk report, and the user of the container.
