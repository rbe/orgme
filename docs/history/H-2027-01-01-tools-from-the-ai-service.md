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
- api-design: `ConfirmAction` gets `inAnswer`. `/api/ai/service` forwards `/settings/tools` and `/settings/tools/load`. `GET` and `POST /api/settings` lose `mcpServers`.
- observability: a failure of the list has one log line until it changes. A failed call has one log line with the name of the tool and the code.
- performance: the list is asked once for each question, at the same time as the subsystems, with a limit of 3 seconds.

## Develop

- `aiServiceTools.ts` is new, `waitForOwner` in `pendingActions.ts` is new, and `mcp.ts`, `nodeRuntime.ts`, `McpServers.tsx`, `mcpCatalog.ts`, `useMcpServerRows.ts`, and the dependency `@langchain/mcp-adapters` are gone. r-node covers the TypeScript files, and r-shell covers the recipe of the Makefile.
- Decided: `POST /api/settings` ignores a field `mcpServers`, as it ignores every unknown field. If wrong: an old page that is still open seems to save a server.
- Decided: a stored `mcpServers` stays in `settings.json`, and the start names it, because a key there can be the only copy. If wrong: the owner deletes one line by hand.
- Decided: a model gets the input schema of a tool as the service sends it, because a conversion can drop a part of the schema of an MCP server. If wrong: a model sees a part that it does not know.
- Temporary (until rbe/orgme-contract#79 and rbe/orgme-ai#13): `package.json` pins one commit of each pull request. The pins move to the tags after the merge.
- `r-review` runs the gates.

## Review

Not invoked yet.
