# Master audit fixes: intended behaviour, governance and responsibilities

This document records what this PR changes in response to the master audit (`docs/audit/MASTER_AUDIT_2026-11.md`, revision `aff2104`). It was written and committed **before** the code.

**Scope rule.** This PR applies only fixes that the audit marked as **needing no owner or clinical decision**, and that:
- touch **no file behind the BLM wall** (`shared/behavior/engine/`, `shared/behavior/interventionRules.ts`, `server/journeyEngine.ts`, `server/adaptiveEngine.ts`, `server/crisisEngine.ts`). There is therefore no ruleset bump and no wall-exception entry;
- don't overlap the open BLM measurement-fix stack (#273–#276).

Everything else is structured in `docs/audit/REMAINING_WORK_PLAN.md`.

## 1. Intended behaviour

| # | Audit ref | Before | After |
|---|---|---|---|
| F1 | SAF-01 | `POST /api/crisis/sos` ran the full behaviour pipeline (`loadBehaviorRecommendations`) **before** recording the SOS, with no error handling. If the pipeline threw, the caregiver got a 500 and no SOS was recorded or delivered. A stale earlier SOS could already have been closed as superseded. | The pipeline is used **best-effort**, only to choose severity. If it throws, the SOS is still recorded with severity `urgent` (the existing non-action default), delivered and followed up as before, and the failure is logged (`sos_severity_fallback`). An SOS is never lost because the BLM failed. |
| F2 | SAF-02 (engineering part) | On the child tablet, the safety tile's 5-second cooldown started **before** the send and was not reset on failure. A second press within 5 s of a failed send, or while a send was still in flight, showed "Help already alerted — A grown-up was just notified. Help is on the way." although nothing had been delivered. | The cooldown starts only after the server **confirms** the alert. A press while a send is in flight shows a factual "Still sending" message and does not send a duplicate. A press after a failure sends again. "Help already alerted" appears only within 5 s of a confirmed send. The decision lives in a small pure helper (`client/src/lib/crisisSignalGuard.ts`) with unit tests. The success wording ("Help is on the way") is **unchanged**; rewording it is an owner decision (REMAINING_WORK_PLAN P0-4). |
| F3 | BLM-D-01, UX-03, ARC-02 | "Add to care plan" sent no selection. The server recomputed recommendations at click time and added **every** eligible one (up to 6) while the page showed 3. If recommendations changed after the page loaded, the parent adopted ideas they had never read. | The client sends the `interventionIds` of the cards it shows (at most 3). The server applies only those. If any of them is no longer recommended, it answers **409 `RECOMMENDATIONS_CHANGED`** and adds nothing, and the client shows "Your suggestions were updated — please review them and try again" and refetches. `recommendationRanks` remains accepted for compatibility. Sending both fields is a 400. The server-side safety gate still runs on whatever is chosen. |
| F4 | SEC-05 | Therapist access to child data was audit-logged only through `assertChildAccess`, and failures to write the audit row were silently swallowed. The direct therapist routes (summary, trends, adherence, sessions, **export**, crisis view, play-comm reads) wrote no audit row. | `assertTherapistAccessToChild` writes the audit row itself when it grants access and receives the request, so every granting path is covered. `assertChildAccess` no longer logs separately (no double rows). A failed audit write is logged as an error (`therapist_access_audit_failed`) instead of being swallowed. Access is not denied on an audit-write failure; whether it should be is listed for the owner. |
| F5 | SEC-07 | A failed password-reset email logged the caregiver's **email address** through `console.error` in production builds, bypassing log redaction. | The production log carries the user id only, through the structured logger. |
| F6 | SEC-09 | Three 500 handlers (`/api/care-plan-items…`, skill assessment save, assessment analyze) returned the raw `err.message`, which can carry database text. The analyze route returned up to 200 characters of the upstream LLM error body. | 500s return the sanitised `clientErrorMessage(500, …)` ("Internal Server Error"). The LLM failure returns a fixed message ("AI analysis is unavailable right now."), and the upstream body is logged server-side, truncated. |
| F7 | EVD-03 | `ci-rag-isolation.sh` matched only `from "…rag"` imports in three locations, and printed OK when ripgrep errored. | It also matches dynamic `import("…rag…")`, `require("…rag…")` and bare `import "…rag…"`. It covers the server BLM modules (`behaviorPhase3.ts`, `behaviorPipelineCache.ts`, `journeyEngine.ts`, `crisisEngine.ts`, `crisisBehaviorInput.ts`) as well as `shared/behavior`, `shared/instructional-safety` and `behaviorGate.ts`. It allows `import type` (no runtime edge). It **fails closed** on a ripgrep error. A self-test (`scripts/ci-rag-isolation.test.sh`) proves each case. |
| F8 | UX-12 | Five synthetic-journey locators used `getByRole("button", { name: "Yes" }).first()`. Playwright's name match is a case-insensitive substring, so it picked the "Please ask yes and no questions" phrase tile. | The locators use `{ name: "Yes", exact: true }`. |
| F9 | EVD-09 | `server/rag/evidenceWeightsJob.ts` claimed the job sends "the optimization on to Autism Speaks". No outbound connection exists. | The comment states what the job does: it aggregates caregiver evidence marks into local weights. Nothing leaves the server. |
| F10 | DOC-01, OPS-03 | OPERATIONS.md described pre-#251 shutdown and listed built deletion features as "not built". The README quickstart omitted `db:migrate`. INTEGRATION.md described the pre-BLM data flow. The ADR numbers 003 and 004 are ambiguous. | The docs are corrected; INTEGRATION.md is marked historical with a pointer to the current architecture. `docs/adr/README.md` indexes the ADRs, names the duplicate numbers explicitly and notes 013 as drafted elsewhere. Nothing is renumbered (owner decision). |

## 2. Governance
- **Walled files:** none are touched, so the BLM wall guards pass without a wall exception, `RULESET_VERSION` is unchanged and no sign-off is needed.
- **Approvals:** `release/blm-signoffs.json`, `release/blm-wall-exceptions.json` and `shared/instructional-safety/strategyRegistry.ts` are untouched. Only the owner fills approvals.
- **Copy:** no caregiver- or child-facing wording is changed, except two new factual messages:
  - F2 "Still sending";
  - F3 "Your suggestions were updated…".
  Both are listed for owner review.
- **Tests:** every behavioural fix (F1–F7) has a test that fails on the old code. Each is mutation-checked by reverting the fix. No existing assertion is weakened.
- **Not changed:** the committed token in `Community-Buddy (1).zip` (SEC-01). The owner must **revoke** it; removing the file needs per-file owner approval.

## 3. Responsibilities after this change

| Module | Responsibility |
|---|---|
| `server/registerPhase4Routes.ts` (`POST /api/crisis/sos`) | Record and deliver an SOS regardless of BLM availability; severity is best-effort. |
| `client/src/lib/crisisSignalGuard.ts` | Decide, from in-flight state and the last **confirmed** send, whether a safety-tile press sends, is already sending, or is already alerted. |
| `client/src/pages/child/ChildTablet.tsx` | Use the guard; start the cooldown only on confirmed success. |
| `shared/behavior/phase3Schemas.ts` | Apply contract: `interventionIds` (preferred) or `recommendationRanks`, never both. |
| `server/routes/registerBehaviorRoutes.ts` (apply) | Apply exactly the selection the parent saw; 409 when it is stale. |
| `client/src/pages/dashboard/Overview.tsx` | Send the shown cards' ids; handle 409 by refetching. |
| `server/phase4Middleware.ts` | Grant therapist access and audit every grant; surface audit-write failures. |
| `server/security/childAccess.ts` | Delegate therapist auditing to the middleware. |
| `scripts/ci-rag-isolation.sh` | Fail on any runtime import edge from BLM or safety code to RAG; fail closed. |

## 4. Results (2026-11-06)

| Check | Result |
|---|---|
| New tests fail on the old code (RED) | SOS (500 → 201 urgent), safety-tile failure-then-press, apply by ids and the 409, repeated ids, therapist audit (summary, export, audit-failure), email absent from logs, 5xx sanitised, RAG guard self-test (5 failures with the old guard) |
| Mutation checks (fix reverted, tests fail) | Guard logic: 3 fail. Apply id check: 2 fail. Therapist audit call: 3 fail. Relative-depth RAG regex: 2 self-test cases fail |
| `tsc --noEmit` | pass |
| Full `vitest run` (audit probes excluded) | 444 files passed (4 skipped); 5,662 passed, 16 skipped before the review fix; 5,663 with the repeated-id test (baseline at aff2104: 5,640) |
| `contracts:check`, `check:banned-copy`, `check:engine-inventory`, `check:migration-numbers`, `check:behavior-recs-sot`, `check:instructional-all` (with the new self-test), `check:evidence-ledger`, both BLM wall guards, `ci-eslint-new` | pass |
| Independent code review | No critical or high findings. Two medium findings fixed in this PR: relative `../../rag` imports were missed by the guard, and repeated `interventionIds` returned 400 |
