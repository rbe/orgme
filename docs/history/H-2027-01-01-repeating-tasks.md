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

The owner enters a task with a repetition once, and OrgMe adds the same task again on each of its dates. Out of scope: reminders ([W-2027-01-01-g37](../roadmap/W-2027-01-01-g37.md)), repeating events, future dates of a repetition in the calendar, and a write tool for the assistant.

- Question: when should the next "pay rent" task appear? Answer of the owner, 2027-01-01: "On each date, in any case", so February appears on its date even if January is still open.

Checked on main at d6219cf: no code for a repetition or a reminder exists. The page Heute reads only the tasks whose deadline is today, so an overdue task is not on it.

What the owner sees:

- The capture bar takes `!monthly` and "pay rent every month", and a field Wiederholung stands in its options. After the save, the bar names the rule and the first deadline.
- The card of a task shows its repetition and changes it with a select.
- The page Heute has a section for overdue tasks above the tasks of today.
- `list_tasks` and `get_entry` name the rule, so the assistant and `/mcp` see it.

- size: large, because the rule in the entry heading is a storage format.
- boundary: `shared/src/journal/repeatRule.ts` owns the rule and the date calculation as pure functions, `server/src/journal/` owns the next task, writes it with `markdown.ts`, and looks for due dates at the start and at each new day, and the client only sends and shows a rule.
- plan review: the agent `r-reviewer` read the first plan, which added the next task at a finish, and returned 10 findings. Kept from them: the AI decides the type of a text with a phrase, the day file and the write order are named, `dueUntil` leaves out finished entries, the suffix `@31` goes only with a real change, and the select shows an unusual rule. The change also edits [ADR-0007](../adr/ADR-0007.md) decision 10, [ADR-0011](../adr/ADR-0011.md) decision 7, the `orgme-api` skill, the capture syntax in Einstellungen, and the glossary. After the answer of the owner the plan changed to a task on each date. The findings on a finish and its take-back then had no object.
- security: a new input `repeat` on `POST` and `PUT /api/entries`, and `dueUntil` on `GET`, behind the sign-in that exists. Each value must match its exact form, or the answer is `400`, because the value goes into the entry heading.
- privacy: no new kind of data, nothing leaves the machine, and no text of an entry is logged.
- ux-ui-design: a native select with a label, so a keyboard reaches it. An icon and a text show the repetition, not only a colour. All texts are German and English.
- api-design: `POST` and `PUT /api/entries` answer the entry as before. A wrong `repeat` answers `400`. An unknown entry answers `404` as before.
- observability: the owner sees a wrong value as an error at the control. One new log line names the id of an entry whose next task could not be written, with the cause.
- performance: once for each day, and after a write of a repeating task, one pass over the entries in memory. Each new task writes two day files, and one repetition adds at most 31 tasks at once. `dueUntil` filters the rows in memory as the other filters do.

## Develop

The rule and its calculation stand in `shared/src/journal/repeatRule.ts`, the next task and the daily look in `server/src/journal/repeatingTask.ts`, and the select in `client/src/journal/components/RepeatSelect.tsx`. The demo data has one repeating task. node: the language skill for the TypeScript files. `r-review` runs the gates.

- Decided: a phrase such as "every month" counts at the start or the end of a text of one line, because the owner wants to enter "pay rent every month" as it stands. If wrong: a note becomes a task, which the capture bar shows and the owner changes on the card.
- Decided: a rule without a deadline starts today, because a repetition needs a first day. If wrong: the owner changes the deadline on the card.
- Decided: the page Heute shows all overdue tasks, and no overdue note or event, because those cannot be finished. If wrong: the page is longer, or an overdue note stays hidden.
- Decided: one repetition adds at most the newest 31 missed dates at once, because a mistyped year would write thousands of tasks. If wrong: older missed dates of a daily task are not there.
- Decided: to delete the task that holds the rule ends the repetition, because a deleted task must not come back. If wrong: the owner who wants to skip one date has to enter the task again, or restore it from the recycle bin.
- Failed: the next task at a finish, with a take-back when the finish was a mistake, because the owner chose a task on each date.
- Decided: the calendar shows only the next date of a repetition, because OrgMe stores no later one. If wrong: the owner does not see a later date in the month view.

## Review

Not invoked yet.
