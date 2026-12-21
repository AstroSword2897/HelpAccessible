# V1 code effectiveness and logic report (2026-12-20)

**Scope.** `main` at `f3ef6ff2`, read against the V1 scope as amended in PR #323 (A-20 to A-27).
**Inputs:**
- the SP-4a audit (`docs/architecture/V1_PRELIMINARY_AUDIT.md`, findings F-1 to F-23);
- the first architecture draft (`docs/architecture/V1_SYSTEM_ARCHITECTURE.md`);
- the local CI runs of 2026-12-19/20.

**Evidence level.** Everything here is local, L1 at most. Hosted CI is blocked by billing.

## 1. Summary

The parts that protect a child are built well:
- Talk doesn't wait on anything else;
- each family's data is isolated;
- account deletion is complete and tested against schema drift;
- the BLM only shows signed pairs and fails closed;
- crisis alerts can't double-send.

These are deliberate designs with tests behind them, not luck.

V1 isn't releasable yet, for reasons that sit mostly outside the code paths above:
1. **Talk can't start offline.** There is no offline app shell and no native project (F-3, F-17), which A-4 requires.
2. **A malformed cookie takes every API request down to a 500** (F-4). A fix exists on an unmerged branch.
3. **Two pieces of release evidence can't be trusted as they stand:**
   - the strategy registry lists clinical approvals that nothing shows happened (F-11);
   - GitHub branch protection can't be turned on for this private repository, which the AVAS-5 approval design
     depends on (F-12).
4. **Nothing has reached its required evidence level.** No V1 criterion is at its level and no board task is done
   (F-18). Release status can't be read from the repository today.
5. **NLU and Guidance Notes aren't built** (F-16). They are new V1 scope.

The new logic defect this report found is in password reset. The 5-guess limit on a reset code can be exceeded
by sending guesses in parallel (F-21). I reproduced it: 9 parallel guesses were all compared against the code, against 5 when sent one at a time. That's Medium: the per-IP rate limit still bounds it.

The same run showed why tests miss races like this. The memory storage that most route tests use returns live objects, not snapshots, so check-then-act races don't show there (F-23).

## 2. Verdict per component

**Key:**
- **Effective:** does its job, with tests that prove it.
- **Effective, gaps:** does its job, with listed holes.
- **Built, off:** exists behind a flag that is false for V1.0.
- **Not built.**

| Component | Verdict | Why |
|---|---|---|
| Talk (tablet) | Effective, gaps | Speech is dispatched separately from logging and never awaits the server. The UI contract makes communication impossible to switch off (`uiContract.ts:47`). Gaps: no offline cold start (F-3); it shares a 1,316-line component with secondary panels (F-19) |
| TTS | Effective | A server voice failure falls back to browser speech; errors are swallowed so speech never blocks a tap |
| Accounts and sessions | Effective, gaps | 32-byte tokens; a password change ends other sessions; reset codes are hashed and compared in constant time. Gaps: F-4 (cookie 500), F-21 (attempt race), F-22 (reset token not consumed atomically) |
| Family isolation | Effective | `assertChildAccess` has 28 call sites and 1.7a is merged. AVAS-2 still has to prove that every child-data route is covered (F-9) |
| BLM and safety gate | Effective, gaps | Signed pairs only, fail-closed in production. Nothing is signed yet (F-6), and the registry approvals can't be relied on (F-11) |
| Crisis | Effective, gaps | The unique index prevents duplicate events; alerts claim each attempt before sending. Gaps: a lost insert race skips the child's other triggers for one sweep (F-7); the sweep is per child, sequential, in every web process (F-8); one intermittent test (F-20) |
| Account deletion | Effective | One transaction, a retry path for stored objects and voice, and a system test that fails when a new `child_id` table isn't covered |
| Rate limiting | Effective | Keyed on the trusted IP; auth limits fail closed without Redis (503). In production that makes Redis a sign-in dependency, now stated in the architecture draft |
| Adaptive UI | Effective | Deterministic reducer, per-child advisory lock, golden contract, 15 test files |
| RAG | Built, off; effective, gaps | Only permitted, in-date sources; deterministic ordering. The query can't use its full-text or tag indexes (F-13) |
| AI analysis | Built, off | Governed by A-8 on main; A-17 is pending on an unpushed branch |
| Playtime and Learn | Built, off | 75 client files. Learn is inside Playtime; separating it (A-20) is engineering work in SP-14c |
| Skill baseline | Effective, gaps | Works in-process and through the service. #317 fixed the service image importing the database schema at runtime; #318 needs an owner wall decision |
| Plans and feedback | Effective, gaps | Items can be edited or removed only through a whole-list replace API that no screen calls, with no version check (F-14, corrected) |
| Mail | Effective, gaps | Mailgun only on main. "Required in production" (A-19) is unpushed |
| Observability | Built, not deployed | Dashboards and rules are validated in CI. `console.*` bypasses log redaction in 71 places (F-5) |
| Accessibility | Gaps | Hand-written checks only, with no automated scan (F-15) |
| Migrations | Gaps | 69 of 88 have no down migration (F-1); one number is used twice (F-2) |
| Native, NLU, Guidance Notes | Not built | F-17, F-16 |
| Release control | Gaps | The manifest check is effective. The ledger and board show no criterion or task finished (F-18) |

## 3. Logic issues, ranked

| # | Issue | Severity | Fix | Owner of fix |
|---|---|---|---|---|
| F-4 | A malformed cookie throws in `parseCookie`, and every API request returns 500 | High | Port `fix/verify-3-auth-malformed-cookie` (401 JSON, values with `=` kept) | SP-5c |
| F-3 / F-17 | Talk can't cold-start offline; there is no native project | High | Decide in SP-12a: an offline app shell or the Capacitor shell | SP-12a |
| F-11 | Registry rows say "approved" by named reviewers, with no evidence behind them | High | Owner and clinician confirm each row or reset it to pending. AVAS must never count it as review | Owner, SP-8 |
| F-12 | Branch protection is unavailable, so a merge can't be forced through review | High (for AVAS-5) | Upgrade the plan, or have the gate verify each approval through the reviews API and fail closed | Owner decision |
| F-21 | Parallel guesses get past the 5-attempt reset-code limit | Medium | Claim the attempt atomically (`UPDATE … WHERE attempts < 5 RETURNING`) before comparing; test it with parallel requests | SP-5 |
| F-23 | Memory storage returns live rows, so route tests can't see check-then-act races | Medium | Run concurrency tests for security paths on the Postgres lane, or make memory reads return copies | SP-23 |
| F-7 | A lost crisis-insert race throws and skips the child's other triggers for one sweep | Low | Catch the unique violation for that trigger, then continue | Crisis subplan |
| F-8 | The crisis sweep runs per child, sequentially, in every web process | Medium | One sweep holder (an advisory lock, as rule effectiveness does) and batched reads; measure against the SP-15 budget first | SP-15a |
| F-13 | The RAG query can't use its full-text or tag indexes | Medium | Filter tags in `WHERE`/`EXISTS` and match text with `@@`; check with `EXPLAIN` on a seeded corpus | SP-9b |
| F-14 | Care plan items are edited only via a whole-list replace that no screen calls, with no version check (corrected) | Medium | An edit screen and a version check on replace | SP-19d |
| F-5 | 71 `console.*` calls bypass the pino redaction | Medium | Move them to the logger; a lint rule blocks new ones | SP-22c |
| F-10 | Sessions are looked up before the rate limit runs | Low | Rate-limit first, or accept it and record why | SP-5 |
| F-22 | A reset token is read, used, then deleted | Low | Delete with `RETURNING` as the claim | SP-5 |
| F-1 / F-2 | Down migrations are missing; one number is used twice | Medium / Low | A down migration for each table V1 adds from now on; a check for unique numbers | SP-11a |
| F-20 | `crisisRoutes.test.ts` fails intermittently under load | Medium | Find the socket hang-up; don't retry it away | Crisis subplan |

## 4. Effectiveness measures

| Measure | Value | Reading |
|---|---|---|
| HTTP routes | 141 (59 GET, 70 POST, 5 DELETE, 3 PATCH, 4 PUT) | Only the assessment proxy is mounted conditionally |
| Test files | 526, none skipped | Broad. One known flaky test (F-20) |
| Source files over 800 lines | 9 | `schema.ts` (2,377) and `routes.ts` (1,572) are the largest; `ChildTablet.tsx` (1,316) matters most for A-24 |
| Type escapes | 23 `as any`, 5 `: any`, 0 `ts-ignore`, 9 `eslint-disable` | Low for a codebase this size |
| N+1 loops | 3, all over small bounded lists | Not a problem at V1 scale |
| Release manifest | 8 features, all off | Correct for today's evidence |
| Evidence ledger | 48 criteria, 19 with any evidence, 0 at the required level | Release status can't be read from it (F-18) |
| Board | 115 tasks: 52 not started, 57 in progress, 6 blocked, 0 done | Stale. SP-4b corrects it |

## 5. ML target plan: the CodeRabbit findings

I checked all five findings against `docs/ML_TARGET_PLAN.md`. I didn't edit that file; it's your uncommitted
working document. Each finding holds:

| Finding | What the plan says | Why it's a problem | Suggested change |
|---|---|---|---|
| 1. Shadow metrics treated as proof of lift | 2.2 and the success metric "Shadow lift > catalog" | A shadow ranker is scored on taps the catalog order produced, so the comparison favours the catalog's own positions. It can't show live lift | Call shadow results "offline agreement" only. Claim lift only from the 2.3 canary against a held-out control group, with the metric and sample size set before it starts |
| 2. Dataset hash not reproducible | 0.4 "same window → same hash" | Events that arrive late change the same window after the fact | Pin a snapshot: the window plus an ingestion watermark (or the max event id). The hash covers the rows up to that point |
| 3. Online updates bypass validation | 3.3, line 259: taps update per-child counts or the policy between retrains, "guarded by shadow logging and alerts" | Shadow logs and alerts react after exposure. The served policy changes without passing the offline and safety checks first | Online updates write to a candidate. Only a candidate that passes the same validation as a full retrain gets promoted; otherwise stay with retrain-only |
| 4. Privacy controls arrive too late | 4.1 (line 271) adds the privacy controls; D-5 blocks only shadow logs and 4.1 | Phase 0/1 already ingest and train on child taps before those controls exist | Move minimisation, retention, deletion coverage and consent to before Phase 0 ingestion, and make D-5 block Phase 0 |
| 5. Canary before gate integration | The 2.3 canary serves rankings; 3.5 integrates the gate; D-1 allows an ungated reorder | Real children would see an ungated ranking. That contradicts the plan's own principle that the tile ranker must go through `evaluate()` (lines 37-56) | Move gate integration (3.5) before the canary (2.3), and remove the D-1 ungated option |

Two more points, from the A-25 and ADR-004 rules:
- An ML ranker is a feature under A-25. It turns on only through the release gate, never because it's built.
- It enters only through the `source: "ml"` path in shadow first. That's already the stated intent.

## 6. Your two questions

- **Release fixes after `release/v1.0` is cut.** You chose to keep the release branches. That's now in A-27
  (PR #323, `b76f764f`):
  - `release/v1.0` stays after it's tagged;
  - a fix to the release lands on it through its own PR;
  - the same fix also goes into `main`.

  That last part is my reading; the PR comment flags it for you to confirm.
- **Separating Learn from Playtime.** This is engineering work, not a scope decision. SP-14c gives Learn its own
  state and storage, so it doesn't depend on Playtime being on. That fits A-20 and A-24.

## 7. Recommended order

1. **SP-5c:** port the cookie fix (F-4). It's small, and today any malformed cookie breaks the whole API.
2. **SP-5:** fix the reset-code attempt race and the token consumption (F-21, F-22). Red tests with parallel
   requests come first.
3. **Owner decisions** that unblock AVAS:
   - F-11, the registry approvals;
   - F-12, the GitHub plan or gate-side verification;
   - hosted CI billing;
   - the wall approvals for #318–#320.
4. **AVAS-1 to AVAS-6,** then **SP-4b,** so release status can be read from the repository (F-18).
5. **SP-15a and SP-12a:** measure first (F-8, F-13), then the offline or native decision (F-3, F-17).
6. **Feature work in risk order:** NLU (SP-6), RAG (SP-9), and the rest of P1 and P2. Learn's separation is in
   SP-14c.

## 8. Limits of this report

- **Surface-level rows.** These were checked for existence, flags and tests only:
  - onboarding;
  - dashboard;
  - reports;
  - AI analysis;
  - Playtime and Learn.

  Their subplans audit them in depth.
- **Reasoning, not measurements.** The performance findings come from reading the queries. `EXPLAIN` and load
  numbers come in SP-15a.
- **Reproduction.**
  - F-4 was reproduced.
  - F-21 was reproduced on memory storage with a simulated database delay and snapshot reads, not on Postgres.
  - F-22 comes from reading the code only.
