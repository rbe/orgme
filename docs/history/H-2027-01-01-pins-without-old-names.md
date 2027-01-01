---
id: H-2027-01-01-pins-without-old-names
title: OrgMe uses the versions of bookmarks and foodie without the old names
adrs: []
skills: [r-plan, r-develop, r-node, r-review, r-release, r-record]
roadmap: []
proposals: []
---

# OrgMe uses the versions of bookmarks and foodie without the old names

## Plan

The owner asked on 2027-01-01 to take the old names out of the board file and the JSON export. Version 4.0.0 of `rbe/bookmarks` and version 2.1.1 of `rbe/foodie` do this. OrgMe takes their pages in the versions 4.1.0 and 2.1.1, and its texts name `board.md`. Version 4.1.0 of bookmarks also has the sign-in at the login service. Out of scope: `make move-names`, because bookmarks renames an old `dashboard.md` itself when `board.md` is missing.

- size: normal, because two dependencies change.
- boundary: bookmarks owns the board file, and foodie owns the export. OrgMe only shows their pages and passes the requests on.

## Develop

`r-node` was used. `package.json` pins `v4.1.0` of bookmarks and `v2.1.1` of foodie. `docs/architecture.md` and the sample answer in `SubsystemPage.test.tsx` name `board.md`. The version is 0.14.0.

## Review

All six gates passed on this machine with `TOOLS=host` after the last edit, and no test was skipped.

- security: the lock file changes only the commits of `rbe/bookmarks` and `rbe/foodie`.
- privacy: no personal data is added.
- ux-ui-design: no screen of OrgMe changes.
- api-design: no route and no body changes.
- observability: no message changes.
- performance: no data path changes.
- r-reviewer: not run for the two pins. `r-reviewer` read the board file change and the export change, and named these places in OrgMe.
- regression: none, no code was wrong.
- plan: proven: the page of bookmarks opens in OrgMe with the new version, `client/src/subsystems/views/SubsystemPage.test.tsx`.
