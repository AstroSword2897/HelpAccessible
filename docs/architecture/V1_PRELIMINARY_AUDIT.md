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
| Accounts, sign-in, recovery, permissions | 17, 5 | not yet audited | | |
| Onboarding | 17 | not yet audited | | |
| Talk AAC | 18, 12c | not yet audited | | |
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
| BLM and the safety gate | 8 | not yet audited | | |
| Crisis banner and engine | 8c | not yet audited | | |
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
| Registered HTTP routes | _pending_: to be produced from the Express router at startup | see "Evidence rules" |

## Findings so far

| # | Finding | Evidence | Risk | Owner subplan |
|---|---|---|---|---|
| F-1 | **69 of 88 migrations have no down migration.** All of 001 to 047, and 050 to 063, 065 to 069, 071, 072 and 074, have none. Every migration from 075 on has one. No written rule requires them | `ls migrations/`; no rule found in `docs/TEST_REQUIREMENTS.md`, `docs/OPERATIONS.md` or `CONTRIBUTING.md` | Medium. The CI/CD scenario (AVAS-6) asks that "the down migration works". For older schema the only rollback is restoring a backup. Backfilling downs for applied migrations is a decision, not an automatic fix | SP-11c, SP-16a (migration order and rollback per schema change) |
| F-2 | **Two migrations share number 069:** `069_playtime_world_activity_ledger.sql` and `069_screen_time_override.sql` | `ls migrations/ \| grep ^069_` | Low. `scripts/migrate.sh` applies files in name order, so the order is fixed (`playtime…` before `screen…`), but the number alone doesn't say so. A guard against duplicate numbers would stop it recurring | SP-11c |
