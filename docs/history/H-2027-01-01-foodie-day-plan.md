---
id: H-2027-01-01-foodie-day-plan
title: OrgMe takes Foodie 2.1.0
adrs: [ADR-0026]
skills: [r-plan, r-record, r-develop, r-node, r-review, r-release]
roadmap: [W-2027-01-01-1na]
proposals: []
---

# OrgMe takes Foodie 2.1.0

## Plan

OrgMe builds in `foodie/ui` v2.1.0, so that its bar has the item "Tag planen" and the pages of Foodie save each change at once. Out of scope: no change of the pages of OrgMe itself, and no change of the forwarding route.

The owner wrote on 2027-01-01 about Foodie: "in all views changed data should be saved immediately, no extra "Save"-buttons." The work itself is in pull request 122 of `rbe/foodie`.

- The pin in `package.json` and `package-lock.json` names the tag v2.1.0, and `docs/architecture.md` names it too.
- The new item of the bar opens the page of a day in OrgMe, and a meal of the diary reaches the record route of Foodie through the forwarding route.
- size: normal, because a dependency changes.
- boundary: Foodie owns its pages, and OrgMe only mounts them and forwards their calls ([ADR-0026](../adr/ADR-0026.md) decision 7).
- security: no listener, no secret, and no new route.
- privacy: no new personal data.
- ux: the new item stands between "Tagebuch" and "Wochenplan". The pages keep the look of OrgMe.
- api: no change.
- observability: no change.
- performance: no change in OrgMe.

## Develop

- r-node: the version of OrgMe is 0.13.0. Two tests are new in `SubsystemPage.foodie.test.tsx`.
- `r-review` runs the gates.

## Review

- security: the lock file names the commit of the tag v2.1.0, and no other package changed.
- privacy: no personal data in the diff.
- ux-ui: the item opens the page with one click, and it is marked as the open one.
- api-design: not HTTP, and no export changed.
- observability: no new message and no new log line.
- performance: no claim, and no new request of OrgMe itself.
- gates: `make gates` passed with `TOOLS=host`.
- plan: proven: the pin names the tag v2.1.0, `make setup` installed version 2.1.0.
- plan: proven: the item "Tag planen" opens the page of a day, `SubsystemPage.foodie.test.tsx`.
- plan: proven: a meal is stored through the forwarding route without a button, `SubsystemPage.foodie.test.tsx`.
- regression: none, this change fixes no fault.
- Finding, fixed: the test of the new item loaded no day. It now has a person and a flat, and it checks the day.
- Left alone: a second click on "Tag planen" keeps the day that is open, and only a reload then goes to today. The button "Heute" goes to today.
- Left alone: the own pages of OrgMe keep their buttons.
