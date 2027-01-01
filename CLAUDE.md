# orgme

**OrgMe** (the product name in UI and docs) is a local-first “manage myself” organizer (React + Express + TypeScript): one app with journal/notes, todos, calendar/timeline, and entities, plus search and optional AI across them (local first), and the shell of its subsystems. Finanzen is the subsystem [`rbe/finance`](https://github.com/rbe/finance). Data root: `~/Documents/OrgMe`, overridden by `ORGME_DATADIR` or `--data-dir` (CLI wins).

**Dev:** Vite at `http://127.0.0.1:8175`, API at `http://127.0.0.1:8765`. **Container** (`make run`): `https://127.0.0.1:8444` (port 8443 inside the container), data root `ORGME_DATADIR`. Image smoke joins the network of the container, so it publishes no host port, and checks `GET /api/session`; the body contains `signedIn`. A browser signs in with the link that `make run` or `make sign-in` prints ([ADR-0004](docs/adr/ADR-0004.md) decision 12).

This project ships as the container image `ghcr.io/rbe/orgme`, with a manual publish. It publishes no GitHub release, no npm package, and no binary. [ADR-0018](docs/adr/ADR-0018.md) holds the image decision. `docs/pipeline-rules.md` holds the facts of this repository and its divergences from the pipeline. Node 24 stays in the image (Maintenance LTS until 2028-04-30; no move to Node 26 for now, owner 2026-11-18). The Node major is pinned in `.nvmrc` and in `engines` of `package.json`.

## Architecture

- **Product scope** (modules, non-goals, mobile / remote-access gate): [ADR-0028](docs/adr/ADR-0028.md), with the scope judgement. Locked owner decisions on modules: [ADR-0022](docs/adr/ADR-0022.md).
- **System rules:** start with [ADR-0001](docs/adr/ADR-0001.md) server-side data and client boundary, [ADR-0002](docs/adr/ADR-0002.md) JSON files on disk, [ADR-0006](docs/adr/ADR-0006.md) one server, one data root.
- **Code patterns** (`useQuery`/`useMutation`, routing, state): [ADR-0001](docs/adr/ADR-0001.md) decisions 6 to 8.
- **Lists of the code:** the `orgme-api` skill lists the routes, and the `design` skill lists tokens and components.
- A contract or storage change follows [ADR-0009](docs/adr/ADR-0009.md) decision 4.

@.claude/skills/r-project-setup/rules.md
