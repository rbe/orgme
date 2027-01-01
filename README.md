# OrgMe

Local-first **OrgMe** — a “manage myself” personal organizer in one app (**React** + **Express** + **TypeScript**): journal/notes (markdown), todos, calendar and timeline, and entities, with search and optional AI helpers across all of them (a local model first). It also shows its **subsystems** in one UI: finance, documents, invoices, media, links, food, and mail, each a program in its own repository ([architecture](docs/architecture.md)). Single user, own machine, own files — product scope in **[`docs/adr/ADR-0028.md`](./docs/adr/ADR-0028.md)**.

**Start here:** clone the repo, then **`make setup`** and **`make dev`**. Every Make target runs Node inside the **`node:24`** image under Podman, so the host needs only make, git, and Podman, not Node. **`make run`** serves the built image at **`https://127.0.0.1:8444`**. Before you open a PR, run **`make ci`** (the Linux jobs, ending with **`report`**; it does not publish). If you use AI assistants (Claude Code, Cursor, …), read **[`CLAUDE.md`](./CLAUDE.md)** for session routing and CI gates; **system architecture** is in **[`docs/adr/`](./docs/adr/)** (start with **ADR-0001**, **ADR-0006**). Workflows live under **[`.claude/skills/`](./.claude/skills/)** (`/r-plan`, `/r-develop`, `/r-review`, `/r-release`). The `r-record` skill says where a board entry goes.

## Requirements

- **Podman**, **make**, and **git**. The host needs nothing else. `make doctor` checks that this machine has them, and on macOS `make podman-start` starts the Podman machine.
- **Node.js** only if you run `npm` directly: the version in [`.nvmrc`](./.nvmrc) and [`package.json`](./package.json) `engines`. `node_modules/` from `make setup` is the Linux install from the Node image; run `npm ci` again before using it with a host Node.

## Quick start

```bash
make setup
make dev
```

- **API** — default [http://localhost:8765](http://localhost:8765) (`make dev-server` or `npm run dev:server`; default port constant: **`shared/src/kernel/httpConstants.ts`**)
- **Client** — Vite on [http://127.0.0.1:8175](http://127.0.0.1:8175) (proxies `/api` to the API; `make dev` runs both). `make dev` keeps its data in **`data/`** in the checkout by default, the folder `make run` uses. `DATA_DIR` sets another folder (see Data directory). `make dev` starts no AI service, so OrgMe has no AI there.
- **Sign-in** — `make run` and `make dev` print a link that is valid for 10 minutes. Open it once in each browser, which then stays signed in until 90 days after its last use. See [Sign in](#sign-in).
- **Language** — OrgMe and the pages of its subsystems are in German and in English. Press **EN** at the top right, or **English** in the menu on a phone. The browser keeps the choice.
- **AI** — `make run` also starts the AI service of [rbe/orgme-ai](https://github.com/rbe/orgme-ai) from its local image. Build it once with `make setup` and `make build` in the checkout of that repository. Then set the AI in OrgMe under Einstellungen → KI-Einstellungen. The settings and the keys are in **`~/.config/orgme-ai`**, not in the data root. Without the image, OrgMe works without AI ([ADR-0007](docs/adr/ADR-0007.md) decision 9).
- **Subsystems** — `subsystems.json` in the data root lists the subsystems that OrgMe shows and starts, for example `{ "subsystems": [{ "name": "finance" }, { "name": "bookmarks" }] }`. Finanzen is the subsystem `finance` of [rbe/finance](https://github.com/rbe/finance) since 2026-12-31. It reads the folder `finance/` of the data root as it is. Without the entry, OrgMe shows no Finanzen. The launcher of `make install` starts no subsystem.
- **Assistant and subsystems** — The assistant uses a subsystem only after you turn on „Werkzeuge von <name>“ in Einstellungen → KI-Assistent. The switch is there for each started subsystem that has tools: bookmarks, reelbox, emailtodisk, foodie, erechnung, finance, and odisee. With erechnung on, the assistant can also write an invoice draft and mark an invoice as sent. It asks only for what OrgMe does not know, such as a new buyer and the service period. The PDF needs the template (.ott) that you upload to the sender in Einstellungen. The sent mark is final. The text above the chat names the subsystems that are on. The descriptions of the tools take much room in the model: those of OrgMe and foodie have about 24,000 characters, finance adds about 12,000, and bookmarks, erechnung, and odisee together add about 14,000. Turn on only what you use. Give a local model a context of 32,000 tokens or more. Ollama takes the length from `OLLAMA_CONTEXT_LENGTH`.
- **Web, memory, and MCP servers** — Einstellungen → KI-Einstellungen has more tools for the assistant, each with its own switch, all off at start: read a web page, search the web with Brave Search (it needs your key of Brave), Memory, and MCP servers that you add by their web address. Before each call to the internet or to an MCP server, the assistant shows what goes where, and it waits for „Ausführen“. Memory keeps notes as text files in **`~/OrgMe/agent-memory`**, which you can open, change, and delete, and it asks nothing. To use another folder, set **`AGENT_MEMORY_DIR`** for `make run`. With `DEMO=1`, the notes are in the demo folder ([ADR-0007](docs/adr/ADR-0007.md) decision 5).
- **Reminders** — the page Heute lists overdue tasks, what is due today, and the follow-ups that are due. Einstellungen → Erinnerungen turns on one message of the browser a day, from 8:00 on, while OrgMe is open in a tab. Each browser has its own switch ([ADR-2027-01-01-z9a](docs/adr/ADR-2027-01-01-z9a.md)).
- **iCloud calendar** — Einstellungen → iCloud-Kalender connects OrgMe with the calendars of Apple. You need an app password: sign in at [account.apple.com](https://account.apple.com), open the app passwords, and make one for OrgMe. Then choose the calendars that OrgMe reads, and the one that gets your new events. At the start no calendar gets new events. The button **Abgleichen** on the page Kalender syncs both ways, from 30 days back to 365 days ahead. Nothing else calls iCloud. When both sides changed an event, OrgMe shows both versions and you choose one. OrgMe shows each date of a series, each invitation, and each calendar without the right to write, and you change them in Apple Calendar. The password is in **`~/.config/orgme`**, or in the folder that `ORGME_SETTINGS_DIR` names, not in the data root ([ADR-2027-01-01-rs6](docs/adr/ADR-2027-01-01-rs6.md)).
- **Container** — `make run` starts the Podman pod `orgme-pod` with OrgMe, the AI service, and the subsystems listed in `subsystems.json` of the data root, and publishes only [https://127.0.0.1:8444](https://127.0.0.1:8444) (port 8443 inside the container; host ports stay in 8000–8999, [ADR-0018](docs/adr/ADR-0018.md)). The certificate is under **`ORGME_DATADIR/tls/`**. OrgMe calls each subsystem with HTTPS only and trusts only the certificate in **`<data root>/<name>/tls/cert.pem`** of that subsystem ([ADR-0025](docs/adr/ADR-0025.md) decision 4).

## Sign in

OrgMe answers only a browser that is signed in, and a program that has a token ([ADR-0004](docs/adr/ADR-0004.md) decisions 12 and 13).

**With the login service.** Build the image of [rbe/orgme-login](https://github.com/rbe/orgme-login) once: `make images ONLY=orgme-login`, with the checkout beside this one. From then on, `make run` starts the service and prints its link.

- **First start:** the browser asks about one more certificate, for `https://localhost:8453`.
- **A new link:** `make sign-in`.
- **Sign out:** "Abmelden" in the sidebar opens the page of the service. It signs out this browser or all browsers. OrgMe follows within one minute.
- `make stop` leaves the service running, because other apps use it too. `podman stop orgme-login` stops it.
- Without the image, and with `make dev` or the launcher, OrgMe uses its own link, as the next part says.

**Without the login service:**

- **A new link:** `make sign-in` in this checkout, while OrgMe runs. For `make dev`, start it again. For a container that you started with `podman run`, use its name: `podman exec orgme node dist/sign-in-link.cjs https://127.0.0.1:8444`.
- **One browser, two addresses:** `127.0.0.1` and `localhost` are two addresses for a browser. The link uses `127.0.0.1`.
- **Sign out every browser:** delete the file `orgme/token` in the data root. The next link writes a new one.

**Programs**, with and without the login service:

- **An MCP client**, such as Claude Desktop or LM Studio, needs the header `Authorization: Bearer <token>`, with the content of `orgme/mcp-token` in the data root. The address is `https://127.0.0.1:8444/mcp`. This token opens nothing but `/mcp`. To change it, delete the file and start OrgMe again.
- **A script** that calls `/api` sends the content of `orgme/token` in the same header.

Both files are secrets. A program that can read them can use OrgMe.

## Build all images

`make run` starts the images that are on this machine. After a change in a repository, build its image again, or the pod runs the old program.

```bash
make images                               # the AI service, all subsystems, and OrgMe
make images PULL=1                        # pulls the default branch of each checkout first
make images ONLY="emailtodisk orgme-ai"   # only these checkouts
```

- The checkouts are folders beside this one, with the names of their repositories. A checkout that is missing is left out. If you name it in `ONLY`, that is an error.
- `PULL=1` leaves a checkout as it is when it is on another branch or has open changes, and builds that state. If git cannot pull, the image is not built.
- A failed build does not stop the others. The list at the end shows what was built, what failed, and the branch and the commit of each image.
- An image that was replaced stays on the disk without a name. `podman image prune` removes all such images.

## Data directory

- **Canonical root:** **`~/Documents/OrgMe`** by default. Override with **`ORGME_DATADIR`** or **`npm run dev:server -- --data-dir /path`** (same meaning; absolute path or `~/…`). Journal and entities live under that tree; each subsystem has its own folder **`{root}/<name>/`**; your settings in **`{root}/settings.json`**.
- **Make and Podman:** `make run`, `make dev`, `make dev-server` and `make preview` mount the host folder **`DATA_DIR`** (default **`data`** in the checkout). A relative path starts at the checkout. An absolute path is used as it is, for example `make run DATA_DIR="$HOME/OrgMe"`. Make does not expand `~`, and the path must not contain a space. Podman mounts the folder with `:Z`, so on a host with SELinux it relabels every file in it. Give a folder that holds only OrgMe data, never `$HOME` or a system folder.
- **Downloads of reelbox:** they are in **`reelbox/downloads`** of the data root. To use another folder, set **`REELBOX_DOWNLOADS`**, for example `make run REELBOX_DOWNLOADS="~/Downloads/reelbox"`, or `export REELBOX_DOWNLOADS="$HOME/Downloads/reelbox"` in the profile of your shell, so that each `make run` uses it. The pages show the files of that folder only, and new downloads go there. Files in `reelbox/downloads` of the data root stay but do not show. The backup of the data root does not hold that folder. Podman mounts it with `:z`, so on a host with SELinux it relabels every file in it. Give a folder that holds only downloads. `make run` refuses `/` and your home folder.
- **Demo data:** `make demo-data` writes invented data to **`build/demo`**, and `make run DEMO=1` starts the pod with it. See [Demo data](#demo-data).
- **Image only:** the image reads its data root from **`/app/data`**. Mount any host folder there:

  ```bash
  podman run -d --name orgme -p 127.0.0.1:8444:8443 -v "$HOME/OrgMe:/app/data:Z" ghcr.io/rbe/orgme:latest
  ```

  Then print a link as [Sign in](#sign-in) says.

### Move the data to the new names

Since version 0.12.0, the subsystems `dashboard`, `ernaehrung`, and `odisee26` are `bookmarks`, `foodie`, and `odisee`. Move their data once, before you build the new images:

1. Before you pull a checkout, stop each program with `make stop` there. Stop `make dev` and each launcher with Ctrl-C.
2. Make a backup of `data/` in this checkout, of `~/Documents/OrgMe`, of `~/.config/orgme-ai`, and of `~/.local/share/dashboard` and `~/.local/share/ernaehrung`. A folder that you do not have needs none. If you set another folder, such as `DATA_DIR`, back up that one.
3. Pull this checkout. Give the checkouts beside this one the new folder names, and set their remote to the new address, such as `git remote set-url origin https://github.com/rbe/odisee.git`. An old address still works, because GitHub forwards it.
4. Look at the steps, and then run them:

```bash
make move-names           # prints the steps and changes nothing
make move-names APPLY=1   # moves the data
```

5. Build the images with `make images PULL=1`, and run `make install` again in each checkout whose launcher you use.
6. Delete the old launchers `~/.local/bin/dashboard`, `~/.local/bin/ernaehrung`, and `~/.local/bin/odisee26`. An old launcher would start with a new, empty folder.

The command looks at `data/` of this checkout, or the folder in `DATA_DIR`, at the data root of the launcher, at the folders of the AI service, and at the launcher folders in `~/.local/share`. It stops when a folder with the new name exists. It deletes nothing. Of each settings file that it changes, it keeps the old text as `<file>.before-names`. The one in `~/.config/orgme-ai` has your AI keys, so delete these copies when everything works. The command does not change the text of notes and chats: a link there to `/subsystems/ernaehrung/`, for example, no longer works.

## Demo data

Use it to test by hand without your own data. It needs only Make and Podman.

```bash
make demo-data      # writes build/demo anew, with dates around today
make run DEMO=1     # starts the pod with it, in place of a running pod
make run            # starts the pod with your own data again
```

`make demo-data` also calls `make demo-data` in the checkouts of `rbe/bookmarks`, `rbe/foodie`, `rbe/erechnung`, `rbe/finance`, `rbe/odisee`, `rbe/reelbox`, and `rbe/emailtodisk` that lie beside this one. For a checkout that is missing or has no such target, it prints one line and goes on. It never writes into a folder that has files and no marker file `.demo-data`. Another run deletes every change in the demo folder.

All data belongs together: Alex Muster gets a new kitchen from Tom Berger, and writes invoices for photos and courses.

| Place                              | What it holds                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Journal, todos, calendar           | Notes, tasks, a repeating task, and events from 40 days ago to 16 days ahead, people, topics, and one entry in the recycle bin |
| Finance                            | Twelve months of a checking account, a credit card, and a depot, with a rent rule. The last 7 days are not imported yet        |
| Reelbox                            | Downloads with and without a transcript, to send to emailtodisk                                                                |
| EmailToDisk                        | An archive of mails and chats with their summaries                                                                             |
| Bookmarks                          | A board with systems and links in four subjects                                                                                |
| Foodie                             | Six weeks of meals and symptoms with two patterns to find, and a food planner with two flats, two recipes, and three weeks     |
| Rechnungen                         | Two senders with a template each, two sent invoices (one is overdue), three drafts without a PDF, and one gap in the numbers   |
| `build/demo/to-import/bookmarks`   | Bookmarks of a browser. One is on the board already                                                                            |
| `build/demo/to-import/foodie`      | Older meals as CSV. One row is not valid on purpose                                                                            |
| `build/demo/to-import/erechnung`   | The invoice TB-117 as a ZUGFeRD PDF, and a PDF without XML                                                                     |
| `build/demo/to-import/odisee`      | The two invoice templates, to upload one in the settings of the invoices                                                       |
| `build/demo/to-import/finance`     | The latest bank files. They overlap the stored bookings by 7 days. `girokonto-abgeschnitten.xml` is damaged on purpose         |
| `build/demo/to-import/emailtodisk` | A chat with a voice message, and documents                                                                                     |

## Verify (same idea as CI)

```bash
make ci
```

Runs **`setup`**, **`build`**, **`editorconfig`**, **`format`**, **`lint`**, **`test`**, **`integration`**, **`coverage`**, **`docs`**, and **`report`**, inside the Node 24 image, and does not publish. **`make format-fix`** rewrites the files with Prettier. A push to **`main`** also runs **`publish-container`** after **`build`** and **`test`**. **`make verify`** is the checks and ends in Vitest. **`make dev`** is the Vite dev server. **`make build`** and **`make test`** do the CI work on a laptop too. **`make help`** lists other targets. The shared pipeline rules and where this repository differs from them: **[`docs/pipeline-rules.md`](./docs/pipeline-rules.md)**.

Verbose nested `make` lines: **`make V=1 ci`** or **`make V=1 test`**.

## Docs

- **[`CLAUDE.md`](./CLAUDE.md)** — short session entry (data root, gates, links to ADRs); **`.claude/skills/`** for procedures; **rules** in **`docs/adr/`**.
- **`docs/`** — ADRs (`docs/adr/`), proposals (`docs/proposals/`), and the roadmap (`docs/roadmap/`, one file for each row). The `r-record` skill holds the board rules.

## Pipeline

Delivery is the container image **`ghcr.io/rbe/orgme`**. A push publishes nothing by default. The job **`publish-container`** runs only when the owner starts it from the Actions tab, or on a push to **`main`** when the repository variable **`AUTO_PUBLISH`** is `true`. The image gets the tags **`<X.Y.Z>-<run>`** and **`latest`**, and `<X.Y.Z>` comes from the nearest `v*` tag. After a merge to **`main`** that raises the version in `package.json`, the job **`release-tag`** creates that tag. A tag push does not start a run. Each job runs the Makefile target with its name, and a line in the diagram is that job’s **`needs`** entry. The facts of this repository are in [`docs/pipeline-rules.md`](./docs/pipeline-rules.md).

```mermaid
flowchart LR
  setup --> build
  setup --> test
  setup --> docs
  build --> publishContainer[publish-container]
  test --> publishContainer
  setup --> releaseTag[release-tag]
  build --> releaseTag
  test --> releaseTag
  docs --> releaseTag
  setup --> report
  build --> report
  test --> report
  docs --> report
  publishContainer --> report
  releaseTag --> report
```
