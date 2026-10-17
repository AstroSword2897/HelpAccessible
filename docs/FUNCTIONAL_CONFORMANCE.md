# Functional conformance matrix

Each client route and API group, the source of its intended behaviour, the tests per layer that **assert**
that behaviour (test bodies read, not just file names), and a status. Statuses follow
`docs/TEST_REQUIREMENTS.md`:
- **Verified:** tests assert the intended behaviour and pass.
- **Partially:** some behaviour is asserted, the row says what is missing.
- **Unverified:** no test.
- **Failed:** a test shows the behaviour is wrong.

Hosted CI evidence tied to a commit is still required before any row counts for release. The statuses
here are from local runs.

Sections are added one area at a time (plan Block C). A CI check that fails when a route or API group has
no row comes with the last section.

## 1. Behavioural learning module and caregiver support (C-1, 2026-10-16)

Sources: `v1_intel` §5, §6, §8; ADR-004; ADR-015; `docs/behavior-evidence-map.md`;
`docs/backlog/C-1-blm-governance-conformance.md`.

| Route / unit | Intended behaviour | Unit / route tests | System | Synthetic | Status |
|---|---|---|---|---|---|
| `POST /api/behavior-events` (ABC log) | Caregiver logs an ABC event for their own child; validates; sensory tags reach adaptive; crisis evaluation runs | `registerBehaviorRoutes.test.ts` (201, 400, 403 non-caregiver, 403 other family, 404) | `behavior-closed-loop.system.test.ts` | `abc_log.yaml` | Verified |
| `GET /api/behavior-events` | Own child's events, severity filter | `registerBehaviorRoutes.test.ts` (filter, 403, 404) | closed loop | none | Verified |
| `GET /api/behavior-events/patterns` | Patterns for own child | `AbcLog.test.tsx` (client); `registerBehaviorRoutes.exportProfile.test.ts` (owner 200, other family 403) | none | none | Verified |
| `GET /api/behavior/recommendations` | Deterministic ranked recommendations with rule ids, gate decision, trace on request | `registerBehaviorRoutes.test.ts` (windowDays, trace, 403); `pipeline.golden.test.ts`; `test/conformance/blm.conformance.test.ts` (gate decision, rule ids, determinism with feedback on) | closed loop | `behavior_recommendations.yaml` (loads dashboard only) | Partially: F1 (feedback attribution), F3 (clinical sign-off), F6 (no rule-set version) open |
| BLM pipeline B1-B7 | Windowing, matching, scoring, inference, selection; no ML or retrieval input | `shared/behavior/engine/*.test.ts` (golden, equivalence, hardening, invariance); conformance "no retrieval input" | n/a | n/a | Verified for determinism; F1, F4 open |
| Outcome feedback (B7 → B3/B6) | Per the comments: boost and cap tied to the completed or neglected intervention | `outcomeCalibration.test.ts`, `scorePatterns.test.ts` (arithmetic only); conformance `it.fails` F1 ×2 | none | none | **Failed** (F1: child-wide attribution); F4 direction undecided |
| `POST /api/care-plan/apply-recommendations` | Caregiver adds chosen ranks; idempotent; the gate decides whether an item may be applied (plan §2.1) | `registerBehaviorRoutes.test.ts` (inserted = stored, 409 duplicate); `registerBehaviorRoutes.gate.test.ts` (`it.fails` F2) | closed loop | **none** | **Failed** (F2: the gate's `eligible` is ignored) |
| `GET/PUT /api/care-plan/items` | Read; replace by caregiver only | `registerBehaviorRoutes.test.ts` (replace persists, therapist 403) | none | none | Verified |
| `POST /api/behavior/interventions/complete` | Records a completion with cooldown; own child only | `registerBehaviorRoutes.test.ts` (cooldown, 400 unknown id, 400 future, 403 other child's item, duplicate flag) | closed loop | **none** | Verified (no synthetic) |
| `GET /api/behavior/outcomes` | Outcome trends for own child | `registerBehaviorRoutes.test.ts` (shape, 404); `...exportProfile.test.ts` (other family 403) | closed loop | none | Verified |
| `GET /api/behavior/journey` | Journey for own child | `registerBehaviorRoutes.test.ts` (result); `...exportProfile.test.ts` (other family 403, unlinked therapist 403) | none | none | Partially: linked-therapist read not tested |
| `GET /api/behavior/export` | One child's own records; owner only | `registerBehaviorRoutes.exportProfile.test.ts` (own data only, 403, 404, 400; mutation-checked) | none | none | Verified |
| `GET/PUT /api/behavior/learner-profile` | Caregiver reads and writes own child's profile; a complete profile enables phase-4b inference | `registerBehaviorRoutes.exportProfile.test.ts` (round trip, 403 ×3, 400) | none | none | Verified; note: `PUT` relies on a cache flush and does not bump the data revision |
| Instructional safety gate on BLM output | Validates eligibility for the real child; apply refuses what it rejects | conformance (decision present); `it.fails` F2 | none | none | **Partially**: called with `childId: 0` and default flags; result not enforced at apply |
| Clinical sign-off of the rule set | Every pattern→intervention row BCBA-signed, strength ≥ Moderate (evidence map policy) | conformance (every live pair has a map row) | n/a | n/a | **Failed**: 11/11 rows `draft`, `_Pending_`; Emerging rows live |

**Gaps still to close in this area:** synthetic journeys for care-plan apply and completion; a
linked-therapist journey read; owner and BCBA decisions on F1-F4 (C-1 §5).
