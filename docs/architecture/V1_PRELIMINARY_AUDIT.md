# V1 preliminary audit of `main` (SP-4a)

Status: **in progress**. This audit runs before the validation registry (AVAS-1) is filled. It finds out what is
built on `main` and where the risks are, so the registry, the performance pass (SP-15a) and the native decision
(SP-12a) start from evidence, not assumptions. It produces two things:

1. a first draft of `docs/architecture/V1_SYSTEM_ARCHITECTURE.md`;
2. the audit table below: one row per V1 scope component, saying what is built and which tests assert it. SP-4b
   copies these rows into the registry.

Audited commit: `origin/main` at `f3ef6ff2`. Scope: `docs/v1_intel` as amended through A-27 (PR #323, not yet
merged). A-17 to A-19 are pending on `feat/v1-required-ai-rag-mail`.

## Evidence rules

- **A claim needs evidence.** Every "built" claim cites `file:line` on the audited commit. Every "tested" claim
  names the test file and the test name, and says whether the test asserts the behaviour (status, data, refusal
  reason) or only that something renders or returns.
- **Earlier documents are leads, not evidence.** `ARCHITECTURE.md`, `ARCHITECTURE_NOTES.md`,
  `docs/SERVICE_BOUNDARIES.md`, `docs/audit/MASTER_AUDIT_2026-11.md` and the board can point where to look. A claim
  they make counts only once it is re-checked against the audited commit. Where they disagree with the code, the
  code wins, and the disagreement is listed.
- **Measurements come from the code or a run, not estimates.** Counts (routes, tables, migrations, tests) are
  produced by a command or a script that is recorded next to the number. Route lists come from the registered
  Express router, not from regular expressions over the source.
- **Nothing is fixed during the audit.** A defect found here is recorded with its evidence and an owner subplan.
  The fix is made in that subplan, which writes its tests first.
- **No clinical judgement.** The audit records what the code does. Whether a behaviour is clinically appropriate
  is for the reviewer named in the registry.

## What each row covers

For each scope component, with `file:line` evidence:

| Aspect | Question |
|---|---|
| Request path | Which client code calls which route, and which server module and storage call answer it |
| Boundary | Which modules it imports and is imported by, and whether that matches A-23 and A-24 |
| Data | Tables, indexes and query patterns on its main read paths (with `EXPLAIN` for the main ones) |
| State ownership | Client, server or offline queue; what survives a restart |
| Outside services | Calls to other services or hosts, and what happens when they are down |
| Sync or async | What blocks a request and what runs later |
| Offline | Behaviour with no network, from a cold start |
| Operations | Health, readiness, metrics and alerts it depends on |
| Tests | Test files that assert its behaviour, and the gaps |
| Risk | High-risk findings, each assigned to SP-15a, SP-12a or the subplan that owns the component |

## Audit table

_Filled in component by component; a row stays "not yet audited" until its evidence is recorded._

| Component (scope) | Subplan | Built | Tested | High-risk findings |
|---|---|---|---|---|
| Release foundation (manifest, registry, ledger) | 0, 1, 4a, AVAS | not yet audited | | |
| Accounts, sign-in, recovery, permissions | 17, 5 | **Yes.** A password change ends every other session and issues a new one (`server/routes/registerAuthRoutes.ts:217-237`). Rate limits key on `req.ip` under `trust proxy` = 1 (`server/security/rateLimit.ts:39`, `server/index.ts:59`). Child access goes through `assertChildAccess` (`server/security/childAccess.ts:12`, 28 call sites); the indirect-id fix (1.7a) is on main | to be mapped in AVAS-2 group 3 | F-4 (malformed cookie fails every request), F-9 (route inputs), F-10 (session lookup before rate limit) |
| Onboarding | 17 | not yet audited | | |
| Talk AAC | 18, 12c | **Yes, warm offline only.** Speech is dispatched before and apart from logging (`client/src/pages/child/ChildTablet.tsx:511-560`, `590-597`). The UI contract can't silence it: the schema fixes `communicationAlwaysAvailable` to `true` (`shared/adaptive/uiContract.ts:47`), and with no contract the default actions include `communicate` (`ChildTablet.tsx:269`). The board catalog is bundled (`client/src/hooks/use-aac-boards.ts:15`). Taps queue in localStorage, up to 2,000 per child (`client/src/hooks/use-tablet-events.ts:25`) | `ChildTablet.talkNeverWaits.test.tsx`, `talkKeepsEveryWord`, `talkSupportWords`, `talkIndependence.test.ts` | F-3 (no offline cold start) |
| TTS | 18 | not yet audited | | |
| NLU | 6 | not yet audited | | |
| AI intervention analysis | 14e | not yet audited | | |
| RAG and citations | 9 | not yet audited | | |
| Guidance Notes | 20 | not yet audited | | |
| Playtime | 14b | not yet audited | | |
| Learn | 14c | not yet audited | | |
| Automatic Adaptive UI | 14a | not yet audited | | |
| Caregiver dashboard | 19a | not yet audited | | |
| Reports and analytics | 19b | not yet audited | | |
| Skill baseline | 19c | not yet audited | | |
| Plans and feedback | 19d | not yet audited | | |
| Grafana and observability | 14d, 11d | not yet audited | | |
| Security, privacy, data integrity | 5, 22 | not yet audited | | |
| BLM and the safety gate | 8 | **Yes, fail-closed.** Unsigned pairs are refused in production (`server/behavior/signedPairs.ts:69-92`); an unknown `AUXEL_ENV` enforces. `release/blm-signoffs.json` has no sign-offs, so production shows no BLM recommendations | `signedPairs` tests (to be listed) | F-6 (no signed pairs yet: owner/BCBA item) |
| Crisis banner and engine | 8c | **Yes.** One open event per child and trigger is enforced by a partial unique index (`migrations/018_crisis_events.sql:21-23`). Email retries and reminders claim each attempt atomically before sending (`server/crisisAlerts.ts:179`, `248`). The sweep runs in the web process every interval (`server/index.ts`, `runCrisisSweep` at `server/registerPhase4Routes.ts:1021`) | `shared/behavior/phase4.test.ts` and crisis route tests (to be listed) | F-7 (race skips a sweep pass), F-8 (sequential sweep in the web process) |
| Mail | 21 | not yet audited | | |
| Native app | 12 | not yet audited | | |
| Design and accessibility | 13 | not yet audited | | |
| Infrastructure, database, migrations | 11, 16 | not yet audited | | |

## System shape (measured on `f3ef6ff2`)

| Item | Count | How measured |
|---|---|---|
| Server route modules | 23 `server/routes/register*.ts`, plus `server/registerPhase4Routes.ts` and the literal `/health` and `/ready` in `server/routes.ts:38-41` | `ls server/routes/register*.ts` (excluding tests) |
| Client page files | 43 | `find client/src/pages -name '*.tsx' ! -name '*.test.tsx'` |
| SQL migrations | 88 up files; 19 have a `_down` file (048, 049, 064, 070, 073, 075 to 088), 69 do not | `ls migrations/*.sql`; a loop checking `<name>_down.sql` for each up file |
| Drizzle tables in `shared/` | 77 `pgTable(` declarations | `git grep -c 'pgTable(' -- shared` |
| Separate services | `aac-service`, `assessment-service`, `auth-service`, `inference-service`, `voice-service` | top-level directories with their own CI workflow |
| Registered HTTP routes | **141** (59 GET, 70 POST, 5 DELETE, 3 PATCH, 4 PUT). Only the assessment proxy is conditional (`server/routes.ts:62`). 27 carry a child or record id in the path; most take the child id in the query or body | the app built as at startup (`registerRoutes`, `server/routes.ts:37`) with a closed-port `DATABASE_URL`, then Express 5's router stack walked; script kept with the audit's working files |

## Findings so far

| # | Finding | Evidence | Risk | Owner subplan |
|---|---|---|---|---|
| F-1 | **69 of 88 migrations have no down migration.** All of 001 to 047, and 050 to 063, 065 to 069, 071, 072 and 074, have none. Every migration from 075 on has one. No written rule requires them | `ls migrations/`; no rule found in `docs/TEST_REQUIREMENTS.md`, `docs/OPERATIONS.md` or `CONTRIBUTING.md` | Medium. The CI/CD scenario (AVAS-6) asks that "the down migration works". For older schema the only rollback is restoring a backup. Backfilling downs for applied migrations is a decision, not an automatic fix | SP-11c, SP-16a (migration order and rollback per schema change) |
| F-2 | **Two migrations share number 069:** `069_playtime_world_activity_ledger.sql` and `069_screen_time_override.sql` | `ls migrations/ \| grep ^069_` | Low. `scripts/migrate.sh` applies files in name order, so the order is fixed (`playtime…` before `screen…`), but the number alone doesn't say so. A guard against duplicate numbers would stop it recurring | SP-11c |
| F-3 | **Talk can't start offline in the web build.** There is no service worker or other offline app shell in the repo, so with no network the app doesn't load. Once loaded, Talk keeps working offline: the catalog is bundled and taps queue locally | no service-worker, PWA or Workbox file or dependency in `git ls-files`, `package.json` or `vite.config.ts` | **High** for A-4 ("Talk must work offline, including cold start"). The native shell decision (SP-12a) decides whether this is met by the app shell or the native wrapper | SP-12a, SP-12c, SP-18b |
| F-4 | **One malformed cookie fails every API request from that browser.** `parseCookie` decodes every cookie with `decodeURIComponent` (`server/routes/httpContext.ts:64-71`). A bad `%` sequence in any cookie on the domain throws `URIError` (reproduced), `sessionMiddleware` (`:125-147`) rejects, and the error handler returns 500 (`server/index.ts:153-164`). The parser also cuts values at a second `=`; session tokens are hex, so the session cookie itself is not affected | reproduced with `tsx` on the audited commit | **High.** It locks the user out, including Talk's event sync, until the cookie is cleared. A fix exists on the unmerged branch `fix/verify-3-auth-malformed-cookie` | SP-5c |
| F-5 | **Some error paths log with `console.*`, bypassing the pino logger and its redaction.** Examples: the global error handler (`server/index.ts:157`) and the crisis sweep (`server/registerPhase4Routes.ts:1023-1038`) | source | Medium. Error objects can carry request data into logs without redaction | SP-22c |
| F-6 | **No BLM pair is signed.** Enforcement works and fails closed, so production shows no BLM recommendations until a BCBA signs pairs for the current rule set | `release/blm-signoffs.json` (`"signoffs": []`) | Not a defect; an owner dependency that decides whether the BLM delivers anything in V1 | Owner (BCBA), SP-8a |
| F-7 | **A crisis race costs one sweep pass.** `persistNewCrisisTriggers` checks for an open event, then inserts (`server/crisisEngine.ts:370-374`). If the sweep and a request-triggered evaluation race, the unique index rejects the second insert. That throws out of the loop, so the child's remaining trigger types wait for the next sweep, and the sweep logs a failure | source; index at `migrations/018_crisis_events.sql:21-23` | Low. No duplicate events or emails; at worst a delay of one sweep interval for a second trigger type | SP-8c |
| F-8 | **The crisis sweep runs in every web process, one child at a time.** `runCrisisSweep` evaluates each child active in the last 30 days sequentially (`server/registerPhase4Routes.ts:1025-1033`). Its run time grows linearly with families, and every instance runs it | source | Medium at scale. Correct today (the unique index and the atomic claims prevent duplicates), but the run time and duplicated work grow with instances and families | SP-15a, SP-11d |
| F-9 | **Most child-data routes take the child id from the query or body, not the path.** Only 27 of 141 routes have an id in the path | generated route list | Medium for test design. The AVAS-2 authorization suite can't find child-data routes from paths; it needs each route's input schema (`shared/routes.ts`) | AVAS-2 |
| F-10 | **The session lookup runs before the rate limit.** `sessionMiddleware` is mounted before `apiRateLimit` (`server/routes.ts:45-46`), so every API request, including floods with made-up tokens, costs a session-store lookup before it can be limited | source | Low to Medium. Load amplification under abuse | SP-5b |
