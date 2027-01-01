---
id: H-2027-01-01-openid-connect
title: OrgMe signs in at the login service
adrs: [ADR-0004, ADR-0025]
skills: [r-plan, r-record, r-develop, r-node, r-shell, r-review, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: []
proposals: []
---

# OrgMe signs in at the login service

## Plan

OrgMe lets the login service `rbe/orgme-login` sign the browser in, when its image is on the machine, and the owner can sign out of one browser or of all browsers there. Out of scope: the subsystems that run on their own ([W-44](../roadmap/W-44.md)), the launcher, `make dev`, and a sign-in with Keycloak, Microsoft, Google, or GitHub.

- Question: who signs in at a company? Answer of the owner, 2027-01-01: "One OrgMe for each person". [ADR-0028](../adr/ADR-0028.md) stays.
- Question: which program signs in? Answer of the owner, 2027-01-01: "Own login service".
- rule change: [ADR-0004](../adr/ADR-0004.md), [ADR-0025](../adr/ADR-0025.md): "Own login service", 2027-01-01.
- size: large, because it changes who may call OrgMe and adds a protocol.
- boundary: `server/src/access/` owns the sign-in. `loginService.ts` is the one client of the service, and `loginRoutes.ts` and the guard ask only it. The page knows only `/api/session` and `/login`.
- security: two new open routes, one secret that OrgMe reads from a folder, one new outbound address on this machine. A failed check answers 400, 401, or 503.
- privacy: no personal data. No token and no code in the log.
- ux-ui-design: without a sign-in the page goes to the service. An open page stays below the sign-in page. A link "Abmelden" in the sidebar. German and English.
- api-design: `GET /api/session` gets the optional field `login`. `POST /api/session` answers 404 with a login service.
- observability: one line for each failure of the service.
- performance: at most one question a minute for each token.
- plan review: `r-reviewer` read the plan together with the code, see Review.

## Develop

- node: the language skill for the TypeScript files.
- shell: the recipe of `make run` and `make sign-in`.
- Found in a real browser, and fixed: two tabs that signed in at the same time shared one cookie, and the first one failed.
- Decided: OrgMe uses the service as soon as its image exists, because the owner then needs no setting. If wrong: a browser needs one sign-in more after the image is built.
- Decided: a silent login service closes OrgMe for browsers, because a sign-out must not fail without a sign. If wrong: OrgMe is not usable while the service is stopped.
- Decided: `make stop` leaves the service running, because other apps will use it. If wrong: one small container stays.

## Review

Not invoked yet.
