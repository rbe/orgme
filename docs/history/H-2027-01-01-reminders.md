---
id: H-2027-01-01-reminders
title: Reminders
adrs: [ADR-2027-01-01-z9a]
skills: [r-plan, r-develop, r-node, r-review, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: [W-2027-01-01-g37]
proposals: []
---

# Reminders

## Plan

The page Heute lists the follow-ups that are due, and the browser shows one message a day about what is due, if the owner turns it on. Out of scope: a message while no tab is open or on another device, a reminder before an event starts, and a reminder for a date of a subsystem.

- Question: how should OrgMe remind the owner of a task? Asked on 2027-01-01 with three options: the page Heute and a message of the browser (recommended), only the page Heute, or wait for the phone. This plan follows the recommendation. The pull request merges only after the answer.
- size: normal, because it adds one filter to a route and one small part to the client, and stores nothing on the server.
- boundary: the server filters the entries by follow-up, `client/src/calendar/lib/` decides what is due and when the message comes, the shell only starts the look, and Einstellungen only shows the switch.
- security: a new query value `followUpUntil` behind the sign-in that exists. A value that is no date answers `400`.
- privacy: the message shows the first three texts, and the system of the owner can keep them in its message list. The hint at the switch says so, and the switch starts with off. Nothing leaves the machine and nothing is logged.
- ux-ui-design: the switch is the one that Einstellungen uses, so a keyboard reaches it. If the browser refuses the permission, a text under the switch says what to do. All texts are German and English.
- api-design: `GET /api/entries` gets `followUpUntil`, which works as `dueUntil` does. The `orgme-api` skill names it.
- observability: a look that fails writes one warning to the console of the browser, and the next look tries again. The page Heute shows its own error.
- performance: after 8:00 one look reads the entries once for that day, in three requests. Later looks that day read only the storage of the browser.

## Develop

Not invoked yet.

## Review

Not invoked yet.
