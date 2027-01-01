---
id: H-2027-01-01-no-save-buttons
title: Remove the save buttons
adrs: [ADR-2027-01-01-n4s, ADR-2026-12-19-pr2]
skills: [r-plan, r-record, r-develop, r-node, r-review, r-release]
roadmap: []
proposals: []
---

# Remove the save buttons

## Plan

No page of OrgMe has a save button, and each change of a stored record is stored at once. The pages of Finanzen, bookmarks, and emailtodisk come with their new versions. Out of scope: the iCloud connection, which signs in, and erechnung, reelbox, and odisee, which have no save button.

The owner was asked whether the save buttons on the other OrgMe pages should go too, and wrote on 2027-01-01: "Yes, all "Save"-buttons should go, each action persists".

- The list of the buttons: the editor of an entry, the editor of a note, the name of an entity, the sender of the invoices, and the change of an invoice store at once. The capture bar makes a new entry, so its button says „Anlegen“.
- Empty case: an emptied entry is not stored, and the form says so. Error case: the form keeps the text, names the problem, and offers another try.
- The same action twice: after a lost answer, the next write first reads what the server holds.
- size: large, because more than 20 files change and `PUT /api/invoices/:number` gets a parameter.
- boundary: the form owns when it writes, `useEntryWrite` owns what the server holds, and the server owns the data.
- security: no new listener, no secret, and no new input.
- privacy: no new personal data is stored or logged. The test data is invented.
- ux: a state line, a reason for a field that is not valid, and closing that waits for the write.
- api: `PUT /api/invoices/:number` takes `render=false`, and `POST /api/invoices/:number/sent` refuses a draft without a current PDF.
- observability: a failed write shows in the form, and in the alert of the page when the form is gone.
- performance: one write 600 ms after the last key. The PDF is made only on its button.
- rule change: [ADR-2027-01-01-n4s](../adr/ADR-2027-01-01-n4s.md): "Yes, all "Save"-buttons should go, each action persists", 2027-01-01.
- rule change: [ADR-2026-12-19-pr2](../adr/ADR-2026-12-19-pr2.md): "Yes, all "Save"-buttons should go, each action persists", 2027-01-01.
- plan review: `r-reviewer` read the plan with the first code and found nine points. All are fixed: the type of an entry waits until the editor closes, to open a note stores nothing, a lost answer no longer blocks the next change, a link asks before it leaves a change that cannot be stored, a failed write shows also when the form is gone, a draft opens again with its last change, a template that was not sent is not called stored, the invoice form names a missing date or buyer field, and the search loads again after a change.

## Develop

- r-node: TypeScript. `@rbe/orgme-ui` goes to v0.3.0, and no dependency is new.
- The editor of an entry is now `EntryEditor.tsx`. `EntryCard.tsx` shows the entry.
- The note editor reports a text only when the owner changed it. To open a note alone writes nothing, also when the editor writes the same text in another form.
- The apps come with bookmarks v4.2.0, finance v0.2.0, and emailtodisk v0.16.0. The version of OrgMe is 0.15.0.
- Decided: the PDF of a draft counts as current when it is not older than the invoice JSON. If wrong: the page asks for a PDF that is there already.

## Review

- security: no secret, no listener, no HTML from text, and the server still checks each field.
- privacy: no log line, and the test data is invented.
- ux-ui: each button has a text, an error is an alert, the state is a status line, closing waits for the write, and the page has no sideways scroll at 390 px.
- api-design: `PUT /api/invoices/:number` takes `render=false`, and its answer keeps its shape. `POST /api/invoices/:number/sent` answers `409` without a current PDF. The skill `orgme-api` says both.
- observability: a failed write shows in the form, or in the alert of the page when the form is gone.
- performance: the list of the invoices loads again only when the form closes, because it reads each invoice.
- The owner can try it with `make demo-data` and `make run DEMO=1`. A browser run with the demo data stored a note, a task, and a name, and opening five notes stored nothing.
- plan: proven: an entry stores each change, goes on after a lost answer, and keeps the text when a write fails, `EventFields.test.tsx`.
- plan: proven: a note keeps its type while its editor is open, and opening alone stores nothing, `Notes.test.tsx` and `NoteEditor.test.tsx`.
- plan: proven: a draft is stored without a PDF, and the sent mark refuses an old PDF, `routes.test.ts` of the invoices and `Invoices.test.tsx`.
- plan: proven: the sender stores each change, and a new one has a button, `InvoiceSellerSettings.test.tsx`.
- plan: proven: an empty name is not stored, `Entities.test.tsx`.
- regression: not a fault.
- plan: proven: a time that the keyboard emptied is named as missing, `EventFields.test.tsx`.
- Left alone: an entry whose date changes can leave the page when a list loads by itself. Its change is stored before that.
