---
id: H-2027-01-01-linked-persons
title: The persons of the subsystems link to OrgMe
adrs: [ADR-0025, ADR-2026-12-19-pr2]
skills: [r-plan, r-develop, r-review, r-node, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: [W-42]
proposals: []
---

# The persons of the subsystems link to OrgMe

## Plan

The page of a person in OrgMe shows the persons of the subsystems that link to it, the page Rechnungen links a buyer to a person, and the UI packages get the id of each person. Out of scope: a link that the assistant makes, and a link of a topic.

- Question ([W-42](../roadmap/W-42.md)): does a person in a subsystem point to an OrgMe entity? Answer of the owner, 2027-01-01: yes, in all apps, and each app still runs alone.
- Question: link equal names automatically, suggest them, or only by hand? Answer of the owner, 2027-01-01: suggest, and the owner confirms.
- rule change: [ADR-0025](../adr/ADR-0025.md), [ADR-2026-12-19-pr2](../adr/ADR-2026-12-19-pr2.md): "Persons in all apps (you asked for erechnung and emailtodisk) should link to OrgMe, as OrgMe is "the" integration shell, while any app should be runnable alone.", 2027-01-01.
- size: large, because the change touches more than 20 files.
- boundary: each subsystem stores its links, and OrgMe stores none. `subsystemAsk.ts` asks the subsystems for the search, the timeline, and the persons. The page Rechnungen calls the routes of erechnung through the forwarding route.
- plan review: the design is rule 19 of rbe/orgme-contract, which an independent reviewer read against the code of all apps (rbe/orgme-contract#74). It added the limit of 200 persons and the empty address for the first page.
- security: one new route that reads, the id has a limit, and an address of a subsystem must stay below its mount place.
- privacy: the id, the name, and the page of a person go only to a page of a local subsystem. No log line names a person.
- ux-ui-design: an equal name is selected and says so, one click links it, and each state has a text in German and English.
- api-design: `GET /api/subsystems/persons?id=` has the shape of the search route, and 400 without an id.
- observability: a subsystem that answers wrong is named on the page.
- performance: the page asks all started subsystems at the same time, with the limit of 5 seconds of the search.

## Develop

- The search and the timeline had the same code to ask the subsystems. The persons would be the third copy, so `subsystemAsk.ts` holds it once.
- Decided: a person without a link shows no section, because OrgMe also runs alone. If wrong: an empty text says how to link.
- Decided: a buyer without a customer number is not in the list, because nothing else names it for good. If wrong: erechnung needs another key.
- `r-review` runs the gates.

## Review

- gates: all six ran with `TOOLS=host` and passed. CI runs them in Podman.
- security: the id has 1 to 200 characters and is encoded, an address stays below the mount place, and the token stays on the server.
- privacy: only the id, the name, and the page of a person go to a page of a local subsystem, and no log line names a person.
- ux-ui-design: seen in the browser at 1200 and 390 pixels. The hint of an equal name belongs to the choice, and the button of a link names the buyer.
- api-design: the route has the shape of the search route, and 400 without an id.
- observability: a failure shows once, at its place on the page.
- performance: the subsystems are asked at the same time, with the limit of 5 seconds.
- method, name, and pattern: the search, the timeline, and the persons share `subsystemAsk.ts`, and the reader found no change of the first two.
- finding, fixed: a failure also showed in the shell, because the queries did not say that the page shows it ([ADR-0001](../adr/ADR-0001.md) decisions 6 and 7).
- finding, fixed: with two persons of one name the page offered the first one. It offers nobody now.
- finding, fixed: no test proved that the page Rechnungen shows the buyers, and a test file did not name [ADR-0025](../adr/ADR-0025.md).
- plan: proven: the page of a person shows the linked persons, `Entities.test.tsx`.
- plan: proven: the OrgMe server asks only subsystems with the flag, `subsystemPersons.test.ts`.
- plan: proven: the owner links a buyer with one click, changes the link, and removes it, `BuyerPersons.test.tsx` and `Invoices.test.tsx`.
- plan: proven: the UI packages get the id, the name, and the page of each person, `persons.test.ts`.
- regression: none, this change fixes no fault.
