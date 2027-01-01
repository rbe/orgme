# Glossary

Each row is one term that the user and the agents use for one thing. `r-record` writes each row. The communication contract says when an agent reads this file.

| Term                | Meaning                                                                                                                         | Path                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| ADR                 | An architecture decision record: one file that states a rule for every change, with the reason.                                 | `docs/adr/`                              |
| AI service | The program in its own container that holds the AI settings once and asks the provider for OrgMe and each subsystem. | `docs/adr/ADR-0025.md` |
| assistant           | The in-app AI helper that answers with tools over the journal, the calendar, and the subsystems, and with those of the AI service. `/mcp` offers the tools of OrgMe and the local ones of the subsystems. | `server/src/ai/assistantTools.ts`        |
| board               | The files under `docs/` where people and agents leave decisions, plans, and open work.                                          | `docs/`                                  |
| CI                  | Continuous integration: the GitHub Actions workflow that runs the `make` targets and publishes the container image.             | `docs/pipeline-rules.md`                 |
| data root           | The one folder that holds all OrgMe data, set by `ORGME_DATADIR` or `--data-dir`, with `~/Documents/OrgMe` as the default.      | `server/src/core/orgMeBootstrapRoot.ts`  |
| demo folder         | The folder of invented data that `make demo-data` writes and `make run DEMO=1` starts, with a marker file that guards it.       | `server/src/demo/demoFolder.ts`          |
| design package      | The one package of colour variables, fonts, and basic components that OrgMe and the UI packages share.                          | `.claude/skills/design/SKILL.md`         |
| gate                | One of the six checks `make editorconfig`, `make format`, `make lint`, `make test`, `make integration`, and `make coverage`.    | `Makefile`                               |
| history file        | The record of one slice that has started, in `docs/history/`.                                                                   | `docs/history/`                          |
| local request guard | The server check that answers 403 unless the Host header is `localhost`, `127.0.0.1`, or `[::1]`; it is not authentication.     | `server/src/core/localRequestGuard.ts`   |
| Memory | The tool of the AI service that keeps notes of the assistant as text files in `~/OrgMe/agent-memory`. | `docs/adr/ADR-0007.md` |
| MCP                 | Model Context Protocol: the protocol by which `POST /mcp` offers the assistant tools to other programs, and by which the AI service asks a server that the owner added.   | `server/src/ai/mcpServer.ts`             |
| OrgMe               | The product name in the UI and the docs: a local-first organizer for journal, todos, calendar, and entities, and the shell of the subsystems.      | `README.md`                              |
| pod                 | The Podman pod `orgme-pod` that `make run` starts with OrgMe and the subsystems listed in `subsystems.json`.                    | `server/src/subsystems/podPlan.ts`       |
| product charter     | The document that states the modules of OrgMe, its non-goals, and the gate for mobile and remote access.                        | `docs/adr/ADR-0028.md`                   |
| proposal            | A file in `docs/proposals/` that plans work that is not built yet.                                                              | `docs/proposals/`                        |
| repeat rule | The interval of a repeating task, as `1m` for every month or `2w` for every two weeks. | `shared/src/journal/repeatRule.ts` |
| roadmap row         | One file of `docs/roadmap/`: a feature, a defect, or a question that is not done.                                               | `docs/roadmap/`                          |
| login service | The program of `rbe/orgme-login` that signs the browser of the owner in, for OrgMe and each app that runs on its own. | `server/src/access/loginService.ts` |
| sign-in link        | The address with a signed code, valid for 10 minutes, that signs a browser in to OrgMe.                                         | `server/src/access/signInLink.ts`        |
| subsystem           | A separate application with its own repository that OrgMe forwards requests to and shows in its one UI.                         | `server/src/subsystems/subsystemList.ts` |
| subsystems.json     | The file in the data root that lists the subsystems by name and address.                                                        | `server/src/subsystems/subsystemList.ts` |
