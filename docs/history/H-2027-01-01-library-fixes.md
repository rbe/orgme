---
id: H-2027-01-01-library-fixes
title: Update js-yaml to the fixed versions
adrs: []
skills: [r-component-upgrade, r-develop, r-review, r-release]
roadmap: []
proposals: []
---

# Update js-yaml to the fixed versions

## Plan

The lock files take the versions that fix the open security alerts of GitHub. Out of scope: each other library, and each range in `package.json`.

- size: normal, because the change updates dependencies.
- boundary: only the lock files and the version of OrgMe change. The server reads the head of the Markdown files with gray-matter, which uses js-yaml 3. The development tools use js-yaml 4.

What the new versions change, read in their release notes and in the advisories:

- js-yaml 4.3.3 limits the length of a text that it builds from an array key (GHSA-2xrw-5p2q-h55j, high).
- js-yaml 3.15.3 has the same fix for the old line. OrgMe reads the head of its Markdown files with it, through gray-matter.

No release note names a change that breaks a caller. This change replaces #1 of Dependabot.

## Develop

The lock file holds the new versions with the checksums of the npm registry. `npm ci` accepted them.
The version is 0.8.1, because the image holds the new js-yaml 3.

- Decided: nothing without the owner.

## Review

Gates: `make gates` passed in host mode, with shfmt 3.15.0 in place of 3.10.0. No shell file changes, and CI runs the pinned version.

An independent review compared each changed entry with the npm registry (version, address, checksum) and each dependent range. It found no fault in the lock files. It found inexact sentences in this text in some repositories of the task, and they are corrected.

security: the change removes known faults and adds no package, no listener, and no secret.
No other check applies, because no screen, no data, no route, and no message changes.

- plan: proven: js-yaml 3.15.3 below gray-matter, `make lint` and `make test` passed after `npm ci`.
- plan: proven: js-yaml 4.3.3 for the development tools, `make lint` and `make test` passed after `npm ci`.
- plan: proven: OrgMe has the version 0.8.1, `package.json` and `package-lock.json` name it.
- regression: none, this change fixes no fault of the project.
