---
name: "orgme-api"
description:
  "HTTP API reference — routes, query params, bodies, status codes, and DTO names in shared/src/kernel/types.ts.
  Use when adding or changing endpoints, client fetch calls, or shared response types."
related_adrs:
  - "0001"
  - "0004"
  - "0006"
  - "0007"
  - "0009"
  - "0011"
  - "0024"
  - "0025"
---

# API reference (normative)

**Board:** the `r-record` skill says where an entry goes. A planned route family goes to a proposal; a contract bug left open goes to `docs/ROADMAP.md`.

## Contract source

Response and domain shapes are `export interface` and `export type` in `shared/src/kernel/types.ts`. This skill lists routes, parameters, status codes, and DTO names. The rules for routes are in the ADRs: errors and status codes in [ADR-0004](../../../docs/adr/ADR-0004.md). A route change updates this list in the same change ([ADR-0009](../../../docs/adr/ADR-0009.md) decision 4).

Journal, entity, and settings types live in `shared/src/journal/journalTypes.ts`. The barrel `shared/src/kernel/types.ts` re-exports them.

## Express mounts (`server/src/index.ts`)

**Decisions:** [ADR-0006](../../../docs/adr/ADR-0006.md), [ADR-0007](../../../docs/adr/ADR-0007.md). **Automated check:** the drift test `test/skill-code-drift.test.mjs` requires every `app.use('…')` mount below to appear as a substring in this file.

OrgMe: `/api/settings`, `/api/entities`, `/api/entries`, `/api/search`, `/api/calendar/icloud`, `/api/calendar`, `/api/ai` (mounted twice for completion vs agent — same prefix).

MCP server: `/mcp` (not under `/api`; see below).

Shell: `/api/subsystems`, mounted before `express.json()` (see below, ADR-0025 decision 4).

Invoices: `/api/invoices`, mounted before `express.json()` for the raw template upload (see below, ADR-2026-12-19-pr2).

Sign-in: `/api/session`, mounted by `protectOrgMe` before every other router ([ADR-0004](../../../docs/adr/ADR-0004.md) decisions 12 and 13). With a login service also `/login`.

Additionally **`GET /api/recycle`** (not an `app.use` mount) returns deleted entries/entities for the recycle bin UI.

## Base URLs

| Mode         | API                                                                                    |
| ------------ | -------------------------------------------------------------------------------------- |
| Dev          | Express `http://localhost:8765`; Vite proxies `/api/*` from `:5175` (host port `8175`) |
| Prod / image | Same origin as UI, port `8765`                                                         |

---

## Sign-in

Every other route of `/api` answers `401` `{ error }` without the cookie of the browser or `Authorization: Bearer <orgme/token>`.

- `GET /api/session` → `SessionState`: `{ signedIn, login? }`. `login` is `{ address, answers }`, only with a login service. `200`, signed in or not. `500` when the token file cannot be read.
- `POST /api/session` — body `{ code }`, the code of a sign-in link. `201` → `{ signedIn: true }` and the cookie. `400` without a code, `401` for an expired or changed code. `404` with a login service.
- `GET /login?to=<page>` (only with a login service) → `303` to the service. `503` with an HTML page when it does not answer.
- `GET /login/callback?code=&state=` → `303` to the page, and the cookie. `400` or `503` with an HTML page.
- With a login service, `/api` answers a browser `503` `{ error }` while the service does not answer.

---

## Journal and entity reads

- `GET /api/entries` → `Entry[]`, newest first. Query: `date`, `deadline`, `dueUntil`, `followUpUntil`, `entityId`, `type`, `status`, `priority`, `complexity`, `deleted=1`, `limit`, `offset`, `finishedLimit`. Without a limit, the answer has every entry. `finishedLimit` keeps only the newest finished tasks and every open one, before `limit` and `offset`. `400` when one of the three is no whole number of 0 or more.
  `dueUntil` keeps what is not finished and due on that day or before. `followUpUntil` does the same for the follow-up. `400` when one of them is no date.
- `repeat` on `POST /api/entries` and `PUT /api/entries/:id`: the repeat rule of a task, as `1m` or `2w` (ADR-2027-01-01-6ey). `""` ends it. `400` for another form and for a `type` of note or event. A `POST` with `classify: true` and no `type` is a task, or what the AI says; then a note or an event is saved without `repeat`. An answer can hold `1m@31`, which names the wanted day of the month. The newest task of a repetition holds the rule. OrgMe adds the next task on its date, and a past deadline adds the missed ones with the write.
- `duration` on `POST` and `PUT /api/entries`: the length of an event, as `90m` or `2d` for whole days (ADR-2027-01-01-rs6). `""` clears it on `PUT`. `400` for another form and for a note or a task. `PUT` also takes `time` (`HH:MM`) and `opened` (`{content, date, time, duration}`, as the editor opened them): `409` when the entry has changed since, except when it already holds the sent values. `Entry` also has `last_day` and `location`, which no route takes.
- `GET /api/entities/:id` → `CountedEntity`: the `Entity` with `counts` (`entries`, `openTasks`, `finishedTasks`), without the deleted entries. `404` when it is unknown.

---

## `/api/calendar/icloud` (mounted at `/api/calendar/icloud`, before `/api/calendar`)

The sync with iCloud ([ADR-2027-01-01-rs6](../../../docs/adr/ADR-2027-01-01-rs6.md)). Only `PUT /login` and `POST /sync` call iCloud, and only a button of the owner calls them. Each route but `/dates` answers `ICloudStatus`. `400` for a wrong body, `409` while another change or sync runs, and for `/calendars` and `/sync` when no login is stored, `502` when iCloud refuses or does not answer.

| Method | Path                                   | Body or query                                               |
| ------ | -------------------------------------- | ----------------------------------------------------------- |
| GET    | `/api/calendar/icloud`                 |                                                             |
| PUT    | `/api/calendar/icloud/login`           | `{appleId, password, zone}`; no route answers the password  |
| DELETE | `/api/calendar/icloud/login`           |                                                             |
| PUT    | `/api/calendar/icloud/calendars`       | `{selected, target}`; `target` is one of `selected` or null |
| POST   | `/api/calendar/icloud/sync`            | `{choices?: ICloudChoice[]}`                                |
| GET    | `/api/calendar/icloud/dates?from=&to=` | answers `ICloudDate[]`, the dates that OrgMe only shows     |

---

## `/api/subsystems` (mounted at `/api/subsystems`)

The list of subsystems is `subsystems.json` in the data root ([ADR-0025](../../../docs/adr/ADR-0025.md) decision 4). A `url` must be `https` on a loopback host; it may carry a path in front of the routes, such as `https://127.0.0.1:8080/odisee` for odisee. OrgMe trusts only `<data root>/<name>/tls/cert.pem` of the subsystem; without that file the state is `not-started` and a forwarded call answers `502`. DTOs: `SubsystemList`, `SubsystemStatus`, `SubsystemSearchResult`, `SubsystemSearchHit`, `SubsystemPersonsResult`.

| Method | Path                                 | Response                                                                                                                                                                                                                          |
| ------ | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/subsystems`                    | `SubsystemList`: each listed subsystem with `state` `started`, `not-started`, or `error`; `500` names a broken file                                                                                                               |
| GET    | `/api/subsystems/search?q=`          | `SubsystemSearchResult`: the hits of each subsystem whose health says `"search": true`, and `problems`; `400` without `q` (decision 13)                                                                                           |
| GET    | `/api/subsystems/timeline?from=&to=` | `SubsystemTimelineResult`: the records of the days `from` to `to` of each subsystem whose health says `"timeline": true`, newest day first, and `problems`; `400` for a wrong day or `from` after `to` (decision 13)              |
| GET    | `/api/subsystems/persons?id=`        | `SubsystemPersonsResult`: the persons of each subsystem whose health says `"persons": true` that link to the person `id` of OrgMe, and `problems`; `400` without `id` or with more than 200 characters (decision 15)              |
| POST   | `/api/subsystems/send`               | `SubsystemSendResult`: body `{from, to, paths}`; `sent` with the page of each new record, `problems` per path; `400` for a wrong body, `404` when not listed, `409` when `from` gives nothing or `to` takes nothing (decision 14) |
| any    | `/api/subsystems/:name/<path>`       | the answer of `<path>` of that subsystem, streamed; `404` when not listed; `502` when it does not answer                                                                                                                          |

## `/api/invoices` (mounted at `/api/invoices`)

Invoices with rbe/erechnung and rbe/odisee ([ADR-2026-12-19-pr2](../../../docs/adr/ADR-2026-12-19-pr2.md)). OrgMe stores only the sellers (setting `invoiceSellers`); the invoice JSON and the PDFs are in the data folder of erechnung. An error is `{ error }` in German and names the program and the step; `409` when erechnung or odisee is not listed or not started. DTOs in `shared/src/invoices/invoiceTypes.ts`: `InvoiceSeller`, `InvoiceSellerList`, `InvoiceDraft`, `InvoiceJson`, `InvoiceList`, `InvoiceRow`, `InvoiceRendered`.

| Method | Path                                     | Response                                                                                                                         |
| ------ | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/invoices/sellers`                  | `InvoiceSellerList`, ordered by tenant                                                                                           |
| PUT    | `/api/invoices/sellers/:tenant`          | the stored `InvoiceSeller`; `400` for a missing field or a tenant outside 1 to 9                                                 |
| PUT    | `/api/invoices/sellers/:tenant/template` | `204`; raw `.odt` body up to 25 MB, stored as the next revision in odisee; `409` without a seller                                |
| GET    | `/api/invoices`                          | `InvoiceList`: each given number with `state` `draft` or `sent`, its invoice JSON, and `hasPdf` (a current PDF); newest first    |
| POST   | `/api/invoices`                          | `201` `InvoiceRendered`: body `InvoiceDraft`; `problem` names a failed step after the number was given                           |
| PUT    | `/api/invoices/:number`                  | `InvoiceRendered`: changes a draft and renders it, or only stores it with `?render=false`; `404` when not given, `409` when sent |
| POST   | `/api/invoices/:number/render`           | `InvoiceRendered`: renders the stored invoice JSON of a draft again                                                              |
| POST   | `/api/invoices/:number/sent`             | `204`; the number is then final; `409` without a current PDF                                                                     |
| DELETE | `/api/invoices/:number`                  | `204`; `409` when sent                                                                                                           |
| GET    | `/api/invoices/:number/pdf`              | the PDF with the ZUGFeRD XML, `application/pdf`                                                                                  |

## `POST /mcp` (mounted at `/mcp`)

- OrgMe as an MCP server for clients on the same machine, decided in [ADR-0007](../../../docs/adr/ADR-0007.md). Streamable HTTP, stateless: each `POST` gets its own server and transport (`server/src/ai/mcpRoutes.ts`). Body and answer are JSON-RPC 2.0 (`enableJsonResponse`), not the `{ error }` shape of `/api/*`.
- **Tools:** the 6 tools of `createAssistantTools()` and those of each subsystem whose switch is on (ADR-0025 decision 10), converted one to one by `createOrgMeMcpServer` (`server/src/ai/mcpServer.ts`): same name, description and zod input schema. A tool that throws answers `isError: true` with a fixed text; the cause is logged once, without the arguments.
- **Guard:** `localRequestGuard` runs first, so a non-loopback `Host` answers `403` `{ error }` and a foreign `Origin` on a `POST` answers `403`. Then the header `Authorization: Bearer <token>` with the content of `<data root>/orgme/mcp-token` is needed, else `401` with a JSON-RPC error. The cookie and `orgme/token` do not open `/mcp`. `/.well-known/*` answers `404` `{ error }`, because there is no login server.
- **`GET` / `DELETE /mcp`** — `405` with `Allow: POST` and a JSON-RPC error body; there is no session to stream or end.
- Connect: `claude mcp add --transport http orgme http://127.0.0.1:8765/mcp --header "Authorization: Bearer <token>"` (dev; the container serves `https://127.0.0.1:8443/mcp` with a self-signed certificate).

---

## `POST /api/ai/agent` (mounted at `/api/ai`)

- **Body:** `{ messages, threadId?, systemPrompt? }`. `messages` is the new turn only. `threadId` is a free string (default `"default"`; the „Assistent“ panel uses `"assistant"`, a note its entry id). `systemPrompt` is appended after the server's base prompt ([ADR-0007](../../../docs/adr/ADR-0007.md) decision 8).
- **Tools:** every turn gets the 6 tools of `createAssistantTools()`, those of each subsystem whose switch is on, and those of the AI service with the prefix `ai_` ([ADR-0007](../../../docs/adr/ADR-0007.md) decision 5). An external one sends the event `confirm` with `inAnswer: true` and waits; `confirm_expired` closes its dialog after 10 minutes.
- **200** — SSE stream of `AgentStreamEvent`. A run that reaches 10 tool rounds ends with an `error` event in German. **400** — no message, or a body that names `toolset`; nothing reaches the provider. **422** — no AI is set for OrgMe. **502** — the AI service does not answer.
- `GET /api/ai/agent/thread/:threadId` answers `{ exists, messages }`: `messages` is the stored transcript (`AgentTranscriptMessage[]` in `client/src/core/lib/api.ts`), empty when no thread exists. `DELETE` deletes a thread.

## `GET /api/ai/status`

- **200** → `AiState` (`shared/src/ai/aiTypes.ts`): `{ state, provider, model, host, external }`. `state` is `ready`, `not-set-up`, `not-started`, or `failed` ([ADR-0007](../../../docs/adr/ADR-0007.md) decision 9). It never fails because the AI service is missing.

## `POST /api/ai/complete`

- **Body:** `{ messages, system? }`. **200** → `{ content, model }`. **400** — no message. **422** — no AI is set for OrgMe. **502** — any other failure, with a German text of `AI_FAILURE_TEXT`.

## `GET /api/ai/tools`

- **200** — `{ sources }`: where the tools of the AI service come from that the assistant has now (`web`, `brave`, `memory`, or the name of an MCP server), `[]` for none, `null` when the list does not load.

## `/api/ai/service`

- Forwards to the AI service with the token of OrgMe, for the settings page of `@rbe/orgme-ai/ui`: `GET` and `PUT /settings`, `POST /settings/models`, `POST /settings/test`, `GET` and `PUT /settings/tools`, `POST /settings/tools/load`. The bodies are in `shared/openapi.json` of `rbe/orgme-ai`. **404** — any other method or path. **413** — a body over 64 KiB. **502** — the service does not answer. **504** — no answer in 3 minutes.

---
