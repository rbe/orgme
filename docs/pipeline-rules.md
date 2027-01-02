# Pipeline rules

The rules of the pipeline stand once, in the skills `r-project-setup` (the Make contract) and `r-github-pipeline` (the GitHub contract, the publish rules with `AUTO_PUBLISH`, versions, cleanup, and retention). This file does not repeat them. It holds only the facts of this repository and its divergences.

## This repository

|                     |                                                                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Image               | `ghcr.io/rbe/orgme`                                                                                                                                            |
| GitHub repository   | `rbe/orgme`, public. It started on 2027-01-01 without the Git history of the earlier private repository                                                        |
| Default branch      | `main`                                                                                                                                                         |
| Toolchain           | Node 24 in `node:24-bookworm`, run by Podman. The shipped image uses the slim one. The host needs make, Podman, and git                                        |
| `make test`         | The unit tests. `make lint`, `make format`, and `make editorconfig` are their own targets, and the `test` job runs them before `make test` |
| `make integration`  | `true`. The repository has no integration test.                                                                                                                |
| `make coverage`     | Runs the client and the server suite with lcov output. diff-cover reads the two lcov files in one run                                                          |
| `make test-changed` | `vitest related` from `vitest.config.ts`, which lists the client and the server project, because the Vitest workers write no V8 coverage map                   |
| Delivery            | The container image only. See [ADR-0018](adr/ADR-0018.md) decision 6                                                                                           |

## Repository facts

- **`main` has no branch protection.** CI only reports. `make pull-request-merge` checks the run before a merge.
- **Cloud sessions cannot push tags or delete branches.** The CI job `release-tag` creates the release tags. The owner deletes merged branches (Delete branch on the pull request, or Automatically delete head branches in Settings, General).
- **The owner closes Dependabot pull requests.** Agents leave them alone.
- **Tagging.** The version stands in `package.json`, and `package-lock.json` repeats it. `TAG_VERSION_FILE` names `package.json`, so the job `release-tag` creates the tag `vX.Y.Z` after a merge that raises the version. The version of the image comes from the nearest tag through `make version` of `sdlc.mk`. A tag push does not publish. The owner starts `publish-container` from the Actions tab.
- **Running the image.** `make run` of `container.mk` starts the pod `orgme-pod` ([ADR-0025](adr/ADR-0025.md) decision 8), publishes only `https://127.0.0.1:8444`, and mounts `DATA_DIR`. When `REELBOX_DOWNLOADS` is set, it also mounts that folder for `reelbox`, and the owner backs it up separately. It needs Podman and not Node. The owner backs up the whole data directory before a new image runs.

- **The install.** `setup` runs `NODE_SETUP` of `r-node`: `npm ci`, then `npm audit`, which only warns. Each Git dependency is public, so `npm ci` needs no token.
- **Laptop targets.** No job calls `dev`, `dev-server`, `preview`, `run`, `stop`, and `clean`. `ensure-deps` and `data-folder` have no help line, because they are internal steps of the dev targets. `run` and `stop` come from `container.mk` with `RUN_IMAGE = 1`, and the `Makefile` sets the pod variables for the subsystems ([ADR-0025](adr/ADR-0025.md) decision 8).

## Divergences

None.
