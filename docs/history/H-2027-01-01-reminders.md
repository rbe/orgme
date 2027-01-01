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

- Question: how should OrgMe remind the owner of a task? Asked on 2027-01-01 with three options: the page Heute and a message of the browser (recommended), only the page Heute, or wait for the phone. This plan follows the recommendation. The pull request merges only after the answer. If it is "only the page Heute", the files of the message and decisions 2, 3, 4, and 6 of the new ADR go, and the section Wiedervorlagen stays. If it is "wait for the phone", the same holds, and the roadmap row stays open.
- size: large, because the change has more than 20 files. The first plan said normal.
- boundary: the server filters the entries by follow-up, `client/src/calendar/lib/` decides what is due and when the message comes, the shell only starts the look, and Einstellungen only shows the switch.
- plan review: the change became large after the commits 15ff8d8 to c6651cb, so `r-reviewer` read the plan then and returned 9 findings. Changed from them: the look waits one minute for the repeating tasks of the day, the message names the day in its tag, what is due today comes first, the read goes through the query client again, the switch shows a first message at once, an old follow-up of a note makes no daily message, the hint names the lock screen, and the plan says what goes with each other answer of the owner.
- security: a new query value `followUpUntil` behind the sign-in that exists. A value that is no date answers `400`.
- privacy: the message shows the first three texts. They can show on the lock screen, and the system of the owner can keep them in its message list. The hint at the switch says so, and the switch starts with off. OrgMe sends nothing out of the machine, and a warning holds only the name of an error.
- ux-ui-design: the switch is the one that Einstellungen uses, so a keyboard reaches it. A text under the switch says what stands in the way, or that a first message was shown. All texts are German and English.
- api-design: `GET /api/entries` gets `followUpUntil`, which works as `dueUntil` does. The `orgme-api` skill names it.
- observability: a row of failed looks writes one warning to the console of the browser. A failed read is tried again at the next look. A message that the browser cannot show is not. The page Heute shows its own error.
- performance: after 8:00 one look reads the entries once for that day, in three requests. Later looks that day read only the storage of the browser.

## Develop

`client/src/calendar/lib/dueToday.ts` reads what is due, `useDailyReminder.ts` shows the message, `reminderChoice.ts` keeps the choice of the browser, and `ReminderSettings.tsx` holds the switch. `stripMarkdown` moved from `EntryCard.tsx` to `client/src/journal/lib/plainText.ts`, because the message needs it too. One follow-up of the demo data is now due today. node: the language skill for the TypeScript files. `r-review` runs the gates.

- Decided: one message a day at 8:00, because a task has no time of day. If wrong: the hour is one constant in `useDailyReminder.ts`.
- Decided: a follow-up of an earlier day stays on Heute, also on a note, because a missed follow-up must not vanish. If wrong: the owner removes the follow-up on the card.
- Decided: the message shows texts and not only a number, because the owner asked to be reminded of a task. If wrong: the owner turns the switch off, or the message shows the number only.

## Review

The six check agents and `r-reviewer` read the change. `r-reviewer` then read the fixes once more. The session checked and corrected each finding.

- security: no secret in the diff, and `followUpUntil` is checked as a date.
- privacy: fixed: the warning logged the whole error, and the hint at the switch did not say that the system can keep the message.
- ux-ui-design: fixed: one text stood for three causes. Each cause now has its own text in both languages. Left alone: `CLAUDE.md` names no UI language, and [ADR-0026](../adr/ADR-0026.md) decision 10 does.
- api-design: no finding.
- observability: fixed: a failed look raised the alert of the shell each minute.
- performance: no finding, no claim of a gain.
- r-reviewer: fixed: tests for the shell, for Einstellungen, and for off and on again on one day, the text of the new ADR, one warning also after a change of the page, and no read when the browser keeps no day. The points of the plan review are corrected too, each with a test.
- method rule, name rule, and pattern: the functions are small, and what is due stands only in `dueToday.ts`.
- Gates with `TOOLS=host`: `make editorconfig`, `make format`, `make lint`, `make test` (no test skipped), `make integration`, and `make coverage` passed.
- Heute and Einstellungen were seen in a browser with the demo data. The message came with the right texts, with a stand-in for the message function of the browser.
- Left alone: no test on a Mac. So it is not tested that Safari, or a browser with the own certificate of OrgMe, shows the message.
- plan: proven: Heute lists the follow-ups that are due, each entry once, `client/src/calendar/views/Today.test.tsx`.
- plan: proven: `followUpUntil` filters the entries and refuses a value that is no date, `server/src/journal/repeatingTask.test.ts`.
- plan: proven: one message a day from 8:00 on, off at the start, and a click opens Heute, `client/src/calendar/lib/useDailyReminder.test.tsx`.
- plan: proven: a repeating task that the server adds just after the first look is in the message, `client/src/calendar/lib/useDailyReminder.test.tsx`.
- plan: proven: the shell starts the look on each page, `client/src/core/components/Layout.test.tsx`.
- plan: proven: Einstellungen has the switch, `client/src/settings/views/Settings.autosave.test.tsx`.
- plan: proven: the switch says why the browser shows no message, `client/src/calendar/lib/useDailyReminder.test.tsx`.
- regression: none, this change fixes no fault.
