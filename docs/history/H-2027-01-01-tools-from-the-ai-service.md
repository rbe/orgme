---
id: H-2027-01-01-tools-from-the-ai-service
title: The assistant gets its web tools, memory, and MCP servers from the AI service
adrs: [ADR-0004, ADR-0006, ADR-0007, ADR-0012, ADR-0025]
skills: [r-plan, r-develop, r-review, r-node, r-shell, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: []
proposals: []
---

# The assistant gets its web tools, memory, and MCP servers from the AI service

## Plan

The assistant of OrgMe uses the tools that the owner switched on in the AI service (Web Fetch, Brave Search, Memory, and MCP servers by web address), and the MCP servers of OrgMe with their settings, their catalog, and their client go away. Out of scope: these tools in `/mcp`, a change of the MCP server `/mcp`, and a sign-in to an MCP server other than by a key.

- Question of the owner, 2027-01-01: are the MCP servers used today? They are used by the assistant only, and all were off. Then: "We shall move their configuration into orgme-ai."
- Question: which servers stay? Answer of the owner, 2027-01-01: "A: and add "Memory" with a solution to store memory in ~/OrgMe/agent-memory. Next to deliver MCPs along with OrgMe, users can add MCPs by web address." A is: Web Fetch and Brave Search are built in, an own server is only a web address, and no program starts.
- rule change: [ADR-0004](../adr/ADR-0004.md), [ADR-0006](../adr/ADR-0006.md), [ADR-0007](../adr/ADR-0007.md), [ADR-0012](../adr/ADR-0012.md), [ADR-0025](../adr/ADR-0025.md): "We shall move their configuration into orgme-ai.", 2027-01-01.
- size: large, because the change touches more than 20 files and removes a setting.
- boundary: the AI service owns the list, the keys, the connections, and the notes. `aiService.ts` stays the only file that opens a connection to it. `aiServiceTools.ts` makes LangChain tools of its list, and `pendingActions.ts` owns the calls that wait for the owner.
- A call that reaches another host waits for the dialog inside the same answer, so the model reads the result. The dialog of a subsystem tool stays as it is: the model learns that result in the next turn.
- Empty case: no tool is on, or the service is older and has no route: the assistant has no such tool and no line names one. Error case: the model gets a sentence with the reason, and the chat goes on.
- Edge cases: a second click finds no call. No answer in 10 minutes counts as „Abbrechen“. „Stopp“ ends the wait, and nothing is sent. Two calls at the same time show one dialog after the other.
- plan review: an independent reader found eight points. Taken: the folder of Memory in the pod with its own folder for the demo, an event that closes an expired dialog, one dialog after the other on the server, only the true target in the dialog, both chats wait for the list of the tools, `mcpServers` in the start warning, a limit for a call, and two sentences in the base prompt. The prefix `ai_` already keeps the names apart.
- Decided: a second tab that asks in the same thread while a dialog waits is not refused, because two answers in one thread could run at the same time before. If wrong: the thread keeps only one of the two answers.
- security: the header for an action of the owner goes out only after „Ausführen“, and only for that one call. The browser reaches two more routes of the service, and a stored key never comes back.
- privacy: the dialog shows each argument and the target. The text above the chat names the tools before the first question. No log line has an argument or an answer.
- ux-ui-design: the card MCP-Server goes, and a line in the card KI-Assistent says where the tools are. German and English.
- api-design: `ConfirmAction` gets `inAnswer`. `/api/ai/service` forwards `/settings/tools` and `/settings/tools/load`. `GET` and `POST /api/settings` lose `mcpServers`. `GET /api/ai/tools` is new, for the line above the chat.
- observability: a failure of the list has one log line until it changes. A failed call has one log line with the name of the tool and the cause.
- performance: the list is asked once for each question, at the same time as the subsystems, with a limit of 3 seconds.

## Develop

- `aiServiceTools.ts` is new, `waitForOwner` in `pendingActions.ts` is new, and `mcp.ts`, `nodeRuntime.ts`, `McpServers.tsx`, `mcpCatalog.ts`, `useMcpServerRows.ts`, and the dependency `@langchain/mcp-adapters` are gone. r-node covers the TypeScript files, and r-shell covers the recipe of the Makefile.
- Decided: `POST /api/settings` ignores a field `mcpServers`, as it ignores every unknown field. If wrong: an old page that is still open seems to save a server.
- Decided: a stored `mcpServers` stays in `settings.json`, and the start names it, because a key there can be the only copy. If wrong: the owner deletes one line by hand.
- Decided: a model gets the input schema of a tool as the service sends it, because a conversion can drop a part of the schema of an MCP server. If wrong: a model sees a part that it does not know.
- `package.json` pins the tag v0.6.0 of rbe/orgme-ai. The contract stays on the commit b2aebd8 of its pull request 79, because its tag v0.20.0 already has the new names of three apps, which OrgMe takes in the change of the rename.
- `r-review` runs the gates.

## Review

- gates: all six ran on the last state.
- security: the header for an action of the owner goes out only after „Ausführen“, for that one call. Found and fixed: a relative `AGENT_MEMORY_DIR` became a volume of Podman that the owner cannot open.
- privacy: no log line holds an argument or an answer. Found and fixed: `DEMO=1` could use the real notes when `AGENT_MEMORY_DIR` was set, and the line above the chat stayed old after a change in KI-Einstellungen.
- ux-ui-design: found and fixed: Escape in the dialog closed the whole assistant, the keyboard lost its place after the dialog, and the chat of a note lost a typed text when the AI service started.
- api-design: found and fixed: a service without the route looked like a list that did not load. The OrgMe server answers `GET /api/ai/tools` now, and the browser does not read the settings of the service for it.
- observability: found and fixed: the log line of a failed call did not name the cause.
- performance: found and fixed: the browser could wait 3 minutes for the list. It now waits as long as the question itself does, 3 seconds.
- r-reviewer: found and fixed: LangChain refused each call of a tool whose schema has a pattern that JavaScript does not take in its strict form, and a call that waited while the computer slept did not end.
- plan: proven: the wait inside the answer, „Abbrechen“, „Stopp“, 10 minutes, and one dialog after the other, `aiServiceTools.test.ts`.
- plan: proven: the empty case and the error case of the list, `aiServiceTools.test.ts` and `AssistantPanel.test.tsx`.
- plan: proven: the old MCP servers are gone, `git grep` finds only the name in the start warning.
- regression: none, this change fixes no fault.
- Seen in a browser at 1200 and 390 pixels with the real image of rbe/orgme-ai 0.6.0 and an invented model: the dialog, Escape, „Ausführen“, and a note of Memory on the disk.
- Not run: Web Fetch and Brave Search to the real internet, because the cloud machine reaches it only through a proxy.
