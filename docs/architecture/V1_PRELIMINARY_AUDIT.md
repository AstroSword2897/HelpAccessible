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

_Every row now has evidence. "Surface pass" marks rows checked for existence, switches and tests only; their owning subplan audits them in depth before building on them._

| Component (scope) | Subplan | Built | Tested | High-risk findings |
|---|---|---|---|---|
| Release foundation (manifest, registry, ledger) | 0, 1, 4a, AVAS | **Yes, nothing release-eligible.** `release/v1.0.features.json` lists 8 release-controlled features, all `false`; `shared/featureRegistry.ts` has 9 entries. The ledger has 48 criteria: 19 have any evidence and **0** reach their required level (all need L2 or higher). The board has 115 tasks: 52 not started, 57 in progress, 6 blocked, 0 done | `check:evidence-ledger`, `release:manifest` (pass on this commit) | F-12, F-18 |
| Accounts, sign-in, recovery, permissions | 17, 5 | **Yes.** A password change ends every other session and issues a new one (`server/routes/registerAuthRoutes.ts:217-237`). Rate limits key on `req.ip` under `trust proxy` = 1 (`server/security/rateLimit.ts:39`, `server/index.ts:59`). Child access goes through `assertChildAccess` (`server/security/childAccess.ts:12`, 28 call sites); the indirect-id fix (1.7a) is on main | to be mapped in AVAS-2 group 3 | F-4 (malformed cookie fails every request), F-9 (route inputs), F-10 (session lookup before rate limit) |
| Onboarding | 17 | Page exists (`client/src/pages/Onboarding.tsx`). Not examined beyond that in this pass | not mapped | to be audited in SP-17d |
| Talk AAC | 18, 12c | **Yes, warm offline only.** Speech is dispatched before and apart from logging (`client/src/pages/child/ChildTablet.tsx:511-560`, `590-597`). The UI contract can't silence it: the schema fixes `communicationAlwaysAvailable` to `true` (`shared/adaptive/uiContract.ts:47`), and with no contract the default actions include `communicate` (`ChildTablet.tsx:269`). The board catalog is bundled (`client/src/hooks/use-aac-boards.ts:15`). Taps queue in localStorage, up to 2,000 per child (`client/src/hooks/use-tablet-events.ts:25`) | `ChildTablet.talkNeverWaits.test.tsx`, `talkKeepsEveryWord`, `talkSupportWords`, `talkIndependence.test.ts` | F-3 (no offline cold start) |
| TTS | 18 | **Yes** (surface pass). A server voice failure falls back to browser speech and never rejects (`ChildTablet.tsx:540-556`); `speakPhrase` swallows errors so TTS never blocks communication (`:557-559`) | `ChildTablet.voiceTelemetryConsent.test.tsx`, voice service CI | none new |
| NLU | 6 | **Not built.** No NLU or interpretation module exists | none | F-16 (new build; SP-6 starts from nothing) |
| AI intervention analysis | 14e | **Built, switched off.** `assessmentAiAnalysis` is `false` in the V1.0 manifest; A-8 governs on main (surface pass) | to be mapped | depends on A-17 landing |
| RAG and citations | 9 | **Yes, switched off.** Postgres full-text and reviewed tags, no embeddings (`migrations/081_rag.sql:2`, `33`). Only sources with `permission_status = 'granted'`, a permission reference and an unexpired review date are read (`081_rag.sql:12-18`; `server/rag/evidenceIndex.ts:218`). Ordering is deterministic (`:221`). `ragEvidence` is `false` | 5 test files in `server/rag` | F-13 (query does not use its full-text index) |
| Guidance Notes | 20 | **Not built.** The nearest page is Care guidance | none | F-16 |
| Playtime | 14b | **Built, switched off** (surface pass). 75 client source files under `learn-and-play`; flag `learnAndPlay` is `false`. Learn lives inside Playtime (A-2) | Learn & Play journeys BLOCKED with the flag off | separating Learn (A-20) is SP-14c work |
| Learn | 14c | **Built inside Playtime, switched off** (surface pass) | as Playtime | as Playtime |
| Automatic Adaptive UI | 14a | **Yes** (surface pass). Deterministic reducer and UI contract in `shared/adaptive` (13 source files); per-child transitions are serialised with an advisory lock (`server/storage/db/adaptive.ts:189`) | 15 adaptive test files; golden contract `server/__golden__/adaptive-ui-contract.golden.json` | none new |
| Caregiver dashboard | 19a | Pages exist under `client/src/pages/dashboard`. Not examined in depth in this pass | not mapped | to be audited in SP-19a |
| Reports and analytics | 19b | Outcome reports and therapist summaries and trends exist (`/api/behavior/outcome-reports`, `/api/therapist/children/:childId/{summary,trends,export}`) (surface pass) | not mapped | to be audited in SP-19b |
| Skill baseline | 19c | **Yes** (surface pass). In-process or through `assessment-service` (`server/assessmentServiceClient.ts:13`, `server/routes.ts:62`). Open work: #317 (complete-form validation) and #318 (skill check v2) | assessment-service CI; `assessment` and `assessment_submit` journeys | #317 fixed the service image's runtime import of the database schema |
| Plans and feedback | 19d | **Partly.** Care plan items can be listed, created and filled from recommendations (`GET /api/care-plan/items`, `POST /api/care-plan/apply-recommendations`). `POST /api/care-plan/items` replaces the whole list, so editing and removing are possible through the API, but no screen calls it and it has no version check. Evidence feedback and outcome reports exist | `care_plan_apply`, `feedback_lifecycle` journeys | F-14 |
| Grafana and observability | 14d, 11d | **Provisioned, not deployed.** Grafana dashboards are provisioned in `deploy/observability/grafana` (API, behaviour, crisis, data integrity). Prometheus rules and the OTel collector config are checked by `observability-rules.yml` (surface pass) | `observability-rules` workflow (passed locally) | needs Docker or a host (D-18) |
| Security, privacy, data integrity | 5, 22 | **Strong on deletion.** Account deletion removes rows explicitly in one transaction (`server/storage/db/accountDeletion.ts`). A Postgres system test checks that every table with a `child_id` column is classified and deleted (`test/system/account-deletion.system.test.ts:54-76`). An egress allowlist exists (`deploy/egress-allowlist.json`) | system tests; `deleteAccount.test.ts` | F-4, F-5, F-11, F-12 |
| BLM and the safety gate | 8 | **Yes, fail-closed.** Unsigned pairs are refused in production (`server/behavior/signedPairs.ts:69-92`); an unknown `AUXEL_ENV` enforces. `release/blm-signoffs.json` has no sign-offs, so production shows no BLM recommendations | `signedPairs` tests (to be listed) | F-6 (no signed pairs yet: owner/BCBA item) |
| Crisis banner and engine | 8c | **Yes.** One open event per child and trigger is enforced by a partial unique index (`migrations/018_crisis_events.sql:21-23`). Email retries and reminders claim each attempt atomically before sending (`server/crisisAlerts.ts:178`, `248`). The sweep runs in the web process every interval (`server/index.ts`, `runCrisisSweep` at `server/registerPhase4Routes.ts:1021`) | `shared/behavior/phase4.test.ts` and crisis route tests (to be listed) | F-7 (race skips a sweep pass), F-8 (sequential sweep in the web process) |
| Mail | 21 | **Mailgun adapter only** on main (`server/mail/providers/mailgunAdapter.ts`); A-19 (mail required in production) is on an unpushed branch (surface pass) | `reset_password`, `forgot_password`, `crisis_sos` journeys | SP-21 |
| Native app | 12 | **Not started.** No Capacitor dependency and no iOS project | none | F-17 |
| Design and accessibility | 13 | Hand-written label checks only (`test/synthetics/actions/index.ts:517`). No automated accessibility scan (no axe or similar in the repo) | `a11y_login` journey | F-15 |
| Infrastructure, database, migrations | 11, 16 | 88 migrations applied in name order by `scripts/migrate.sh`; CI replays them and runs up/down cycles for the newer ones. `deploy/` holds Caddy, egress, observability and runbooks. No staging or production environment exists yet | `migration-validate`, `backup-restore-drill`, `deploy-rollback-drill` | F-1, F-2, F-8 |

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
| F-7 | **A crisis race costs one sweep pass.** `persistNewCrisisTriggers` checks for an open event, then inserts (`server/crisisEngine.ts:369-372`). If the sweep and a request-triggered evaluation race, the unique index rejects the second insert. That throws out of the loop, so the child's remaining trigger types wait for the next sweep, and the sweep logs a failure | source; index at `migrations/018_crisis_events.sql:21-23` | Low. No duplicate events or emails; at worst a delay of one sweep interval for a second trigger type | SP-8c |
| F-8 | **The crisis sweep runs in every web process, one child at a time.** `runCrisisSweep` evaluates each child active in the last 30 days sequentially (`server/registerPhase4Routes.ts:1025-1033`). Its run time grows linearly with families, and every instance runs it | source | Medium at scale. Correct today (the unique index and the atomic claims prevent duplicates), but the run time and duplicated work grow with instances and families | SP-15a, SP-11d |
| F-9 | **Most child-data routes take the child id from the query or body, not the path.** Only 27 of 141 routes have an id in the path | generated route list | Medium for test design. The AVAS-2 authorization suite can't find child-data routes from paths; it needs each route's input schema (`shared/routes.ts`) | AVAS-2 |
| F-10 | **The session lookup runs before the rate limit.** `sessionMiddleware` is mounted before `apiRateLimit` (`server/routes.ts:45-46`), so every API request, including floods with made-up tokens, costs a session-store lookup before it can be limited | source | Low to Medium. Load amplification under abuse | SP-5b |
| F-11 | **The instructional strategy registry claims clinical approvals that nothing shows took place.** All 10 rows in `shared/instructional-safety/strategyRegistry.ts` carry `reviewState: "approved"` with a named clinical and product reviewer and `approvedAt: "2026-08-15"`. The only check is that the name also appears in `docs/INSTRUCTIONAL_SAFETY_REGISTRY.md`. This is SAF-03 from `docs/audit/MASTER_AUDIT_2026-11.md`, still open | `strategyRegistry.ts:24-37` (first row; same pattern in all 10) | **High.** Under A-25, clinical review must be verifiable. These rows can't count as review evidence; the gate reads `reviewState` (`strategyRegistry.ts:22`) | AVAS-5, SP-8; owner and clinician to confirm or reset to pending |
| F-12 | **Branch protection is unavailable on this repository.** GitHub returns "Upgrade to GitHub Pro or make this repository public to enable this feature" for `branches/main/protection`; the repository is private | `gh api repos/…/branches/main/protection` (HTTP 403) | **High for AVAS-5.** The approval-record design relies on branch protection and code-owner review, so nothing technically stops a merge without review. Either the plan is upgraded, or the gate verifies each record's PR approval through the reviews API itself and fails closed | Owner decision; AVAS-5 |
| F-13 | **The RAG query doesn't use its full-text index.** The text match only ranks (`server/rag/evidenceIndex.ts:178-179`), and the tag filter is applied in `HAVING` after grouping every approved tag of every permitted chunk (`:215-222`). The GIN index on `tsv` (`migrations/081_rag.sql:36`) and the `(kind, value)` tag index can't narrow the search | source | Medium. Correct and deterministic; cost grows with the corpus. Filtering tags in `WHERE`/`EXISTS` would let the indexes work | SP-9b, SP-15a |
| F-14 | **Care plan items can be edited and removed only through a whole-list replace, and no screen does it.** `POST /api/care-plan/items` replaces the child's full list, with sign-in, caregiver and ownership checks (`server/routes/registerBehaviorRoutes.ts:710-733`), but no client code calls it; the client only lists items (`client/src/hooks/use-outcome-reports.ts:16`). The replace has no version check, so two devices editing at once overwrite each other (last write wins). *Corrected 2026-12-20: the first version of this finding said no edit or delete route existed.* | source; client search | Medium for V1 plans and feedback (AUX-124 to 132) | SP-19d: an edit screen, plus a version or `updatedAt` check on replace |
| F-15 | **No automated accessibility scan.** Accessibility is checked by hand-written assertions only; there is no axe or equivalent | `package.json`, `client/`, `test/` | Medium. WCAG regressions are caught only where a test was written by hand | SP-13a |
| F-16 | **NLU and Guidance Notes don't exist yet.** | no matching modules | Expected; they are new V1 scope (A-20, A-22) | SP-6, SP-20 |
| F-17 | **No native project.** No Capacitor dependency and no iOS project | `package.json`; no `ios/` | High for the native and offline requirements (A-4, A-5) until SP-12a decides | SP-12a |
| F-18 | **No V1 criterion is at its required evidence level, and the board shows no task done.** 0 of 48 ledger criteria meet their level; 57 board tasks say `in_progress`, some of which landed on main | `release/v1-evidence-ledger.json`, `release/v1-execution-board.json` | Medium. Release status can't be read from these files today | AVAS-1, SP-4b |
| F-19 | **Nine source files exceed 800 lines.** Notably `client/src/pages/child/ChildTablet.tsx` (1,316), which hosts Talk together with the Learn, Play and My World panels and the adaptive wiring, and `server/registerPhase4Routes.ts` (1,040), which holds the crisis routes and the sweep | `wc -l` over 714 source files | Medium. Talk's isolation (A-23, A-24) is harder to prove while it shares one component with secondary modules | SP-18a, SP-15a |
| F-20 | **An intermittent test on main.** `server/crisisRoutes.test.ts` failed twice in full local runs (`socket hang up`, `ECONNRESET`) and passed alone (28/28) and on re-run | local CI runs of PRs #317 and #319, 2026-12-20 | Medium. A flaky test trains people to ignore red results | SP-23 or the crisis subplan |
| F-21 | **The 5-attempt limit on password-reset codes can be exceeded by parallel requests.** `verifyResetOtp` reads `attempts` and checks the limit (`server/routes/registerAuthRoutes.ts:366-370`), compares the code, and increments only after a wrong guess (`:378`). The increment is atomic (`server/storage/db/auth.ts:236-242`), but the check is not. Concurrent requests all pass the check, so one IP can try up to the auth rate limit (10 per 15 minutes, `server/security/rateLimit.ts:135-140`) against one 6-digit code (`server/security/token.ts:19`), and each extra IP adds 10 more | **Reproduced** (scratch test, not committed): 9 wrong guesses sent one at a time → 5 compared, 4 refused, attempts 5; the same 9 sent in parallel → 9 compared, 0 refused, attempts 9. The run used memory storage with a 5 ms delay and a fresh row per read, to model Postgres (see F-23) | **Medium (security).** The per-code cap is the main defence because the rate limit is per IP. Fix: claim an attempt atomically before comparing (`UPDATE … SET attempts = attempts + 1 WHERE id = ? AND attempts < 5 RETURNING`), with a test that fires parallel guesses | SP-5 (new item next to 5a) |
| F-22 | **A reset token isn't consumed atomically.** `resetPassword` reads the token, sets the password, then deletes the token (`server/routes/registerAuthRoutes.ts:400-408`). Two parallel requests with the same token can both succeed | source | Low. Only the token holder can do this; the last password wins and all sessions are ended | SP-5 |
| F-23 | **Memory storage hides concurrency bugs.** It returns the stored object itself, so a later write changes a row a request already read (`server/storage/memory/auth.ts:158-162`; same pattern elsewhere in `server/storage/memory`). Postgres returns a snapshot. Without a delay and copy added, the F-21 race doesn't show on memory storage | the F-21 scratch run (passes without the copy, fails with it) | Medium (test fidelity). Route tests run on memory storage by default, so check-then-act races pass there and fail on Postgres | SP-23: concurrency tests for security paths run on the Postgres system-test lane, or memory reads return copies |
