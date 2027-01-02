---
id: H-2027-01-02-node-image-with-git
title: Run the tests in a Node image that holds Git
adrs: []
skills: [r-plan, r-develop, r-shell]
roadmap: [W-2027-01-02-8vn]
proposals: []
---

# Run the tests in a Node image that holds Git

## Plan

`make test` and `make coverage` use the Git of the full image `node:24-bookworm` and install nothing. Out of scope: the base image of the shipped image, the user of the container, and the other points of the Regelwerk report.

- size: small, because the change touches the Makefile and one document, with fewer than 50 lines.
- `NODE_IMAGE` also runs `npm ci`, the build, lint, format, and `make move-names`. The Containerfile names its own base image `node:24-bookworm-slim` and does not read `NODE_IMAGE`.
- Declined: the full image only for `make test` and `make coverage`, because the job `test` would then load two Node images.

## Develop

- `NODE_IMAGE` is now `NODE_DEPS_IMAGE` of `r-node`, the full image. `NODE_GIT` only allows the folder `/work`. The dev targets lost their own image setting, because it is now the same image.
- shell: the language skill for the Makefile.
- Decided: nothing without the owner.
- No version change, because the shipped image stays the same.

`r-review` runs the gates.

## Review

Not invoked yet.
