---
id: H-2027-01-01-calendar-sync
title: Calendar sync with iCloud
adrs: [ADR-2027-01-01-rs6]
skills: [r-plan, r-develop, r-node, r-review, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: [W-2027-01-01-czd]
proposals: []
---

# Calendar sync with iCloud

## Plan

A button syncs the events of OrgMe with the calendars of iCloud in both directions, and OrgMe shows the series and the invitations of iCloud. Out of scope: another server, a sync without the button, tasks as reminders, a change of a series or an invitation, an edit of the place of an event, the iCloud series in the timeline and in the search, and the sync of the food planner (W-2026-12-25-n82 of rbe/ernaehrung).

- Question: what does the sync do first? Owner, 2027-01-01: "Both ways in OrgMe". Not chosen: read only, and the food planner first.
- Question: which calendar? Owner, 2027-01-01: "iCloud (Apple Calendar)".
- Question: how does OrgMe treat series and invitations? Owner, 2027-01-01: "Show them, change them only at Apple".
- Question: may four rules in force get an exception for the sync? Owner, 2027-01-01: "A: but can we store the password securely in macOS keychain, retrieving it via `security`- or use another vault like SOPS, age?". The option A was "Yes, change the four rules". The Keychain is the next step, [W-2027-01-01-8wm](../roadmap/W-2027-01-01-8wm.md).
- rule change: [ADR-0002](../adr/ADR-0002.md), [ADR-0004](../adr/ADR-0004.md), [ADR-0006](../adr/ADR-0006.md), [ADR-0028](../adr/ADR-0028.md): "A" (Yes, change the four rules), 2027-01-01.
- size: large, because the day file gets two new fields, a new part of the server speaks to a host outside, and the change has more than 20 files.
- boundary: `server/src/calendar/icloud/` owns the connection, the state, and the sync. It reads and writes entries only through `server/src/journal/eventEntries.ts`, which shares the move of an entry with `PUT /api/entries/:id`. The client only shows the state and starts a sync.
- plan review: `r-reviewer` read the plan and returned 12 findings, and each one changed the plan. The new ADR now says what happens when an event becomes a series or an invitation, when the state is lost, when an event is gone, moved, or purged, which time zone counts, that a text edit keeps an event an event, that an unknown length changes nothing at iCloud, that a button holds only for the versions on the page, that the password belongs to one data root, and how a place stands in the heading. [ADR-0002](../adr/ADR-0002.md), [ADR-0004](../adr/ADR-0004.md), and [ADR-0006](../adr/ADR-0006.md) name the file outside the data root.
- security: a new outgoing connection that carries a password. The client checks each host before it sends, also after a redirect. The password goes to one file with mode 0600 outside the data root, and to no answer and no log line. The routes stand behind the sign-in.
- privacy: titles, notes, and times of events go to iCloud after the owner chose a calendar and pressed the button. The page says so. A log line holds no title. All test data is invented.
- ux-ui-design: the owner connects in Einstellungen and presses „Abgleichen“ on the page Kalender. Without a connection the page has no button. An error and a conflict stand as text with buttons that a keyboard reaches. All texts are German and English.
- api-design: routes below `/api/calendar/icloud`. `409` without a connection or while a sync runs, `502` when iCloud does not answer or refuses the password, `400` for a wrong body. The `orgme-api` skill names them.
- observability: the result names each event that failed. The log gets the kind of the error.
- performance: one sync reads the selected calendars once. The largest case is some thousand events in 395 days. A series stops after 50,000 steps.

## Develop

The day file holds the length and the place of an event, and the calendar, the page Heute, and the assistant show an event on each of its days. `server/src/calendar/icloud/` holds the connection, the state, and the sync. The pages are in `client/src/calendar/`, and `r-implementer` wrote them from a brief. A container of OrgMe mounts the settings folder, also with `make dev`, which now also has the time zone of the machine.

- node: the language skill for all code files. New dependencies: `tsdav` and `ical.js`, with exact versions.
- Decided: a place that changed at iCloud goes into the entry without a question, because OrgMe never changes it.
- Decided: when the owner empties the recycle bin while a sync runs, the sync takes that over at its next save.
- Decided: an event in a day file without a time of day counts as one whole day.
- Check: the sync ran against Radicale 3.9.4, a real CalDAV server on this machine: calendars, new, change, and delete on both sides, and a series. Nothing ran against iCloud, because that needs the login of the owner.
- Check: the pages were opened in Chromium with invented data, wide and narrow.
- Check after the review: an event that moved to another calendar and out of the range was found at Radicale by its UID. A sync of 2,000 invented events took 1.4 s at the first time and 0.2 s without a change, without the network.
- `r-review` runs the gates.

## Review

Not invoked yet.
