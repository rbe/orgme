---
id: H-2027-01-02-quiet-vitest-output
title: Quiet output of Vitest
adrs: []
skills: [r-plan, r-develop, r-node, r-shell, r-review]
roadmap: []
proposals: []
---

# Quiet output of Vitest

## Plan

The Vitest runs print only failed tests and the totals, and `build/test-results/client.xml` and `server.xml` hold every test with its console output. Out of scope: the output of other test tools, and the tests themselves.

- size: small, because the change touches 2 files and fewer than 50 lines.

## Develop

The client run and the server run take `VITEST_ARGS` and `VITEST_COVERAGE_ARGS` of `node.mk`, and each one has its own report file. The coverage scripts of `package.json` no longer name a reporter, because a reporter there adds to the ones of `node.mk`.

- Decided: nothing without the owner.

## Review

- security: no secret, no listener, and no new input in the diff.
- privacy: the console output of passed tests goes from the job log to a file that CI keeps for one day.
- ux-ui-design: does not apply, no screen changes.
- api-design: does not apply, no route and no library interface changes.
- observability: a failed test still prints its name, its error, and its console output.
- performance: does not apply, no hot path changes.
- gates: editorconfig, format, lint, test, integration, and coverage passed. `test` skipped 0 tests. `integration` says unknown, because there is no integration entry.
- plan: proven: only failed tests and the totals are printed, and the report holds every test, the commands above and the files they wrote.
- regression: none, this change fixes no fault.
