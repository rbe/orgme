---
id: H-2027-01-01-repeating-tasks
title: Repeating tasks
adrs: [ADR-2027-01-01-6ey]
skills: [r-plan, r-develop, r-node, r-review, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: [W-2027-01-01-ku6]
proposals: []
---

# Repeating tasks

## Plan

The owner enters a task with a repetition once, and when the owner finishes it, OrgMe creates the same task with the next deadline. Out of scope: reminders ([W-2027-01-01-g37](../roadmap/W-2027-01-01-g37.md)), repeating events, future dates of a repetition in the calendar, and a write tool for the assistant.

Checked on main at d6219cf: no code for a repetition or a reminder exists. The page Heute reads only the tasks whose deadline is today, so an overdue task is not on it.

What the owner sees:

- The capture bar takes `!monthly` and "pay rent every month", and a field Wiederholung stands in its options. After the save, the bar names the rule and the first deadline.
- The card of a task shows its repetition and changes it with a select.
- The page Heute has a section for overdue tasks above the tasks of today.
- `list_tasks` and `get_entry` name the rule, so the assistant and `/mcp` see it.

- size: large, because the rule in the entry heading is a storage format.
- boundary: `shared/src/journal/repeatRule.ts` owns the rule and the date calculation as pure functions, `server/src/journal/` owns the next task and writes it with `markdown.ts`, and the client only sends and shows a rule.
- plan review: the agent `r-reviewer` read the plan and returned 10 findings. The ADR now says what a second finish does after a take-back, when the suffix `@31` goes, that the AI decides the type of a text with a phrase, in which day file the next task stands, in which order the two files are written, and what a hand edit does. `dueUntil` leaves out finished entries. One function settles the rule from the old and the new state of the entry. The select also shows an unusual rule. The change also edits [ADR-0007](../adr/ADR-0007.md) decision 10, [ADR-0011](../adr/ADR-0011.md) decision 7, the `orgme-api` skill, the capture syntax in Einstellungen, and the glossary.
- security: a new input `repeat` on `POST` and `PUT /api/entries`, and `dueUntil` on `GET`, behind the sign-in that exists. Each value must match its exact form, or the answer is `400`, because the value goes into the entry heading.
- privacy: no new kind of data, nothing leaves the machine, and no text of an entry is logged.
- ux-ui-design: a native select with a label, so a keyboard reaches it. An icon and a text show the repetition, not only a colour. All texts are German and English.
- api-design: `PUT /api/entries/:id` with `status: finished` answers the finished entry as before, and the client reads its lists again. A wrong `repeat` answers `400`. An unknown entry answers `404` as before.
- observability: the owner sees a wrong value as an error at the control. No new log line.
- performance: one more write and up to two reads of one day file when the owner finishes a repeating task. `dueUntil` filters the rows in memory as the other filters do.

## Develop

The rule and its calculation stand in `shared/src/journal/repeatRule.ts`, the next task in `server/src/journal/repeatingTask.ts` and the routes, and the select in `client/src/journal/components/RepeatSelect.tsx`. The demo data has one repeating task. node: the language skill for the TypeScript files. `r-review` runs the gates.

- Decided: a phrase such as "every month" counts at the start or the end of a text of one line, because the owner wants to enter "pay rent every month" as it stands. If wrong: a note becomes a task, which the capture bar shows and the owner changes on the card.
- Decided: a rule without a deadline starts today, because a repetition needs a first day. If wrong: the owner changes the deadline on the card.
- Decided: the page Heute shows all overdue tasks, and no overdue note or event, because those cannot be finished. If wrong: the page is longer, or an overdue note stays hidden.
- Decided: a finished task shows no select, because its rule already moved to the next task. If wrong: the owner looks for it on the finished card.
- Decided: the calendar shows only the next date of a repetition, because OrgMe stores no later one. If wrong: the owner does not see a later date in the month view.

## Review

Not invoked yet.
