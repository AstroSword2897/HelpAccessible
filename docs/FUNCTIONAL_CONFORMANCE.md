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
| `GET /api/behavior/recommendations` | Deterministic ranked recommendations with rule ids, gate decision, trace on request | `registerBehaviorRoutes.test.ts` (windowDays, trace, 403); `pipeline.golden.test.ts`; `test/conformance/blm.conformance.test.ts` (gate decision, rule ids, determinism with feedback on) | closed loop | `behavior_recommendations.yaml` (loads dashboard only) | Partially: rule-set version on every response (F6, `rulesetVersion.test.ts`); gate decision for the real child (F2); F3 clinical sign-off open (release gate BLM-1) |
| BLM pipeline B1-B7 | Windowing, matching, scoring, inference, selection; no ML or retrieval input | `shared/behavior/engine/*.test.ts` (golden, equivalence, hardening, invariance); conformance "no retrieval input" | n/a | n/a | Verified: determinism; confidence from observations only (C-2) |
| Outcome feedback (B6, per intervention) | Each intervention's status, goal and next check-in from its own care-plan item and completions; stalled (review date passed, untried) steps back with a barriers prompt (C-2) | `outcomeCalibration.test.ts`, `phase3.test.ts`, `pipeline.test.ts`, conformance (own records only; stalled placement; off on the crisis path); `registerBehaviorRoutes.feedback.test.ts`; mutation-checked | none | none | Verified (local) |
| `POST /api/care-plan/apply-recommendations` | Caregiver adds chosen ranks; idempotent; the gate decides whether an item may be applied (plan §2.1) | `registerBehaviorRoutes.test.ts` (inserted = stored, 409 duplicate); `registerBehaviorRoutes.gate.test.ts` (real gate with pilot halt: refused items not added, reported `gate_refused`, every choice logged) | closed loop | **none** | Verified (local); synthetic journey still missing |
| `GET/PUT /api/care-plan/items` | Read; replace by caregiver only | `registerBehaviorRoutes.test.ts` (replace persists, therapist 403) | none | none | Verified |
| `POST /api/behavior/interventions/complete` | Records a completion with cooldown; own child only | `registerBehaviorRoutes.test.ts` (cooldown, 400 unknown id, 400 future, 403 other child's item, duplicate flag) | closed loop | **none** | Verified (no synthetic) |
| `GET /api/behavior/outcomes` | Outcome trends for own child | `registerBehaviorRoutes.test.ts` (shape, 404); `...exportProfile.test.ts` (other family 403) | closed loop | none | Verified |
| `/dashboard/progress` (Child Progress, 2026-10-27) | Caregiver sees, per area (Talk, hard moments, calm breaks, support requests), one sentence comparing this week with last, why it matters, and a 4-week chart. Numbers come from outcomes, session-log counts and tablet events in the outcome weeks. Says when it can't load; never shows engine terms | `Progress.test.tsx` (sentences, chart descriptions, no engine terms, load failure; weeks-swapped and note-removed mutations); `activityLogCopy.test.ts` (sentences, week bucketing); `DashboardLayout.nav.test.tsx` (Progress in the menu, no Adaptive Engine) | none | none | Partially: no synthetic journey yet |
| `GET /api/behavior/journey` | Journey for own child | `registerBehaviorRoutes.test.ts` (result); `...exportProfile.test.ts` (other family 403, unlinked therapist 403) | none | none | Partially: linked-therapist read not tested |
| `GET /api/behavior/export` | One child's own records; owner only | `registerBehaviorRoutes.exportProfile.test.ts` (own data only, 403, 404, 400; mutation-checked) | none | none | Verified |
| `GET/PUT /api/behavior/learner-profile` | Caregiver reads and writes own child's profile; a complete profile enables phase-4b inference | `registerBehaviorRoutes.exportProfile.test.ts` (round trip, 403 ×3, 400) | none | none | Verified; note: `PUT` relies on a cache flush and does not bump the data revision |
| Instructional safety gate on BLM output | Validates eligibility for the real child; apply refuses what it rejects | conformance (decision present); `registerBehaviorRoutes.gate.test.ts` | none | none | Verified (local): re-evaluated for the real child and live flags; enforced at apply via `commit()` |
| Clinical sign-off of the rule set | Every pattern→intervention row BCBA-signed, strength ≥ Moderate (evidence map policy) | conformance (every live pair has a map row); `npm run check:blm-evidence` | n/a | n/a | **Failed** (release gate BLM-1): 9 live rows unsigned, 2 Emerging, 9 registry approvals ahead of the map |

**Gaps still to close in this area:** synthetic journeys for care-plan apply and completion; BCBA
sign-off of the evidence map (BLM-1); source evidence on the card arrives with RAG-1 (flag off until then).

## 2. Caregiver feedback lifecycle (feedback consolidation package 6, 2026-11-23)

Sources: ADR-019 (#282); `docs/behavior/FEEDBACK_LINEAGE.md` (#284); `docs/behavior/JOURNEY_AUTHORITY.md` (#283);
`docs/behavior/CAREGIVER_GUIDANCE.md` (#285); `docs/behavior/REPORTING_AND_REVIEW.md` (#286); the consolidation
review's required tests (§8).

The chain under test: **observation → interpretation → recommendation → gate → application → feedback**. The
end-to-end evidence is one route-level test, `server/feedbackLifecycle.e2e.test.ts`. It uses the real
pipeline, gate, routes and storage (in memory) and walks a family through the whole chain. Each review case below
names that test and the unit tests behind it.

| # | Review case | Expected | Integration (`feedbackLifecycle.e2e.test.ts`) | Unit / route tests | Status |
|---|---|---|---|---|---|
| 1 | Generated, not displayed | Not caregiver exposure | Rule-effectiveness input lists only the ideas sent as displayed | `ruleEffectivenessJob.test.ts` | Verified (local) |
| 2 | Displayed, not selected | Not adoption | Only applied ideas are `inPlan`; others never reach neglect | `crisisNeglectLineage.test.ts` | Partially: for an id-based apply, *displayed* and *selected* are the same list (Overview sends the ideas it shows, and adopts them all). A shown-but-not-chosen idea needs a UI that lets the caregiver choose among shown ideas. |
| 3 | Selected, refused by the gate | Not applied, never neglected | Pilot halt: nothing added, no neglect trigger | `registerBehaviorRoutes.gate.test.ts` | Verified (local) |
| 4 | Applied | Right care-plan item and snapshot | Item for the idea; snapshot lineage records displayed/selected/allowed/applied/inPlan | `registerBehaviorRoutes.test.ts` (lineage) | Verified (local) |
| 5 | Completion recorded | Activity, not effectiveness | After Done with the item id: status `practising`, card "Tried recently" | `feedbackContract.test.ts`, `outcomeCalibration.test.ts` | Verified (local) |
| 6 | Completion without a plan item | No "Your goal", no "Going well" | Done on an idea not in the plan: status stays `new` ("Suggested") | `outcomeCalibration.test.ts` (plan-first) | Verified (local) |
| 7 | Caregiver reports "not helpful" | Stored apart from completion | Report stored; completions and the recommendations unchanged | `registerOutcomeReportRoutes.test.ts`, `outcomeReportIsolation.test.ts` | Verified (local) |
| 8 | Journey suggests a next step | Cannot bypass approval | (route test) | `registerBehaviorRoutes.journey.test.ts`, `caregiverView.test.ts` | Verified (local, route test in #283) |
| 9 | Missing tablet data | No negative behavioural conclusion | ABC only, no tablet events: no Talk-recovery pattern, ideas still shown | `lowRecoveryRate` M4 abstention tests | Verified (local) |
| 10 | One calm-break session | One episode | Enter + exit events: `enterCount` 1 | `metricDefinitions.test.ts` | Verified (local) |
| 11 | Assessment differs from saved setting | UI shows both | (component tests) | `AppliedSetting.test.tsx`, `VisitPacket.metrics.test.tsx` | Verified (local, component tests in #286) |
| 12 | RAG evidence weights change | BLM ids, order, eligibility unchanged | Recommendations identical with RAG off, on, and on with weights stored | `registerBehaviorRoutes.evidence.test.ts`, `ci-rag-isolation.sh` | Verified (local) |
| 13 | Adaptive UI state changes | BLM logic unchanged | Recommendations identical after the tablet complexity and interface change | `outcomeReportIsolation.test.ts`: no BLM module imports adaptive code | Verified (local): an integration test (tablet complexity and interface change) plus a static check (no BLM module imports adaptive code). Live adaptive events are not replayed. |
| 14 | Caregiver declines | No crisis-neglect signal | Idea removed from the plan: no neglect trigger | `crisisNeglectLineage.test.ts` | Verified (local) |
| 15 | Talk/AAC feedback service fails | Talk remains available | n/a | Static: Talk modules import no feedback, review or recommendation code | Verified (local, static): `client/src/pages/child/talkIndependence.test.ts`. No failure is injected at runtime: Talk never calls these services. |
| + | Therapist review and decision | Plan and settings unchanged | Review + Agree: plan and profile identical | `registerTherapistReviewRoutes.test.ts` | Verified (local) |


Mutation checks of the integration test, each run against its own revert:

| Revert | Failing case |
|---|---|
| Neglect reads every generated idea (before #284) | 2, 14 |
| `displayed` records every generated idea | 1, 2, 4, 5, 7 |
| No plan-first status (before #284) | All (case 6 among them) |
| `LOW_RECOVERY_RATE` without its no-Talk-channel abstention | 9 |
| A report also records a completion | 1, 2, 4, 5, 7 |
| *Agree* archives the plan | 1, 2, 4, 5, 7 (review step) |

**Gaps still to close in this area:**
- Hosted CI runs. GitHub Actions refused jobs on 2026-11-22/23 for an account payment or spending-limit problem.
- Case 2's shown-but-not-chosen state.
- ~~A synthetic journey for outcome reports and therapist reviews~~: added 2026-11-25 (`caregiver.feedback_lifecycle`,
  `caregiver.ask_therapist`, `therapist.send_review`; all pass locally in both modes).
