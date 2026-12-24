# AUX-95: Route writes through the outbox/event bus in production

Jira: Task · Highest · In Progress · labels: analytics, crisis-safety, infra, phase-6.
Repository baseline: `main` @ `71d4b6f`.

- **Description:** "ABC log writes now go to analytics-service directly; adaptive-event and personalization notifications travel over the bus instead of in-process calls. Verify crisis evaluation latency and delivery success rate against the Phase 0 baseline — stop and fix immediately on any regression."
- **Acceptance criterion (Jira comment):** "Crisis delivery latency and success rate meet or beat the Phase 0 baseline for the full dual-run window."

## Acceptance criteria vs. the repository

| Criterion | Evidence | Status | Action |
|---|---|---|---|
| ABC log writes go to analytics-service directly | No analytics-service exists. `POST /api/behavior` runs `createBehaviorEvent` → `applyAdaptiveEvent` → `runCrisisEvaluationForChildWithDelivery` in-process (`server/routes/registerBehaviorRoutes.ts`). `docs/EVENTS.md` says dual-path until Phase 6. | **Contradicted:** the description states as done something that is not | Reword the ticket |
| Adaptive and personalization notifications over the bus | The outbox carries `communication_tap.logged.v1`, `behavior_event.created.v1`, `crisis.fired.v1`, `assessment.completed.v1` (`shared/events/schemas.ts`). There is no adaptive or personalization event type, and no TypeScript consumer. | Unsatisfied | Depends on AUX-88 and AUX-94 |
| Verify crisis evaluation latency and delivery success rate against a baseline | **Before this PR:** crisis metrics were counters only (`crisis.evaluations`, `crisis.fired`, `crisis.suppressed`, `crisis.outcomes`). No evaluation latency and no delivery outcome or latency existed, and `auxel-crisis.json` had three rate panels. | Blocked → measurable after this PR | This PR |
| Meet or beat the Phase 0 baseline for the dual-run window | `docs/PHASE_0_GATE0_VERIFICATION.md` records no crisis latency or success numbers; AUX-118 (the baseline) has no artifact. No deployed environment exists. | Unverifiable | AUX-118 baseline, then an environment |

## Changes in this PR (observability only; no behaviour change)

1. **`server/observability/metrics.ts`:** three new instruments, with no child id in any label:
   - `crisis.evaluation.duration_ms`: histogram per evaluation, with label `outcome` = `fired` | `none` | `error`.
   - `crisis.alert.delivery`: counter per email attempt, with labels `channel` and `outcome` = `delivered` | `failed` | `failed_permanent`.
   - `crisis.alert.delivery_latency_ms`: histogram from the crisis firing (`crisis_events.fired_at`) to a delivered email, with labels `channel` and `attempt`.
2. **`server/crisisEngine.ts`:** `evaluateCrisisTriggers` records the evaluation duration, including when evaluation throws.
3. **`server/crisisAlerts.ts`:** `sendEmailAttempt` records each attempt's outcome, and the latency of a delivered email.
4. **`deploy/observability/prometheus-rules.yml`:** two alerts:
   - `CrisisAlertDeliveryFailedPermanent` (critical): a caregiver or therapist never received a crisis email after every retry.
   - `CrisisEvaluationFailing` (critical): evaluation threw. Unlike the existing `CrisisEvalErrors`, this does not depend on span metrics being enabled.
5. **`deploy/observability/tests/crisis-rules.test.yml`:** promtool tests for both alerts, which run in `observability-rules.yml`.
6. **`auxel-crisis.json`:** panels for evaluation p50/p95, delivery outcomes, delivery success rate, delivery latency p50/p95, and permanent failures.
7. **Tests:** unit tests for the recording, and a Postgres system test of delivery (`test/system/crisis-delivery.system.test.ts`).

**Latency alert thresholds are deliberately not set.** They must come from the AUX-118 baseline; inventing one here would be an unmeasured number presented as a gate.

## Review fix: delivered time is taken after the provider answers (2026-12-13)

**Defect.** `sendEmailAttempt` in `server/crisisAlerts.ts` reads the clock once, before `trySend` calls the
email provider. On success, `recordAttempt` uses that same time for two things:
- the delivery row's `lastAttemptAt`;
- the `crisis.alert.delivery_latency_ms` value (fired → delivered).

So the provider's own time is missing. A provider that takes 5 s is recorded as `latencyMs: 0`, with the delivery
time set to when the attempt started.

**Effect.** The fired-to-delivered panels (p50/p95) and the AUX-118 baseline that will be taken from them read too
low. No alert depends on this latency yet (see above). What a caregiver receives is unchanged.

**Why the existing test missed it.** In `server/crisisMetrics.test.ts`, the mocked provider answers instantly,
so a time taken before the send equals one taken after.

**Fix.**
- **Delivered attempts:** read a delivery time after the provider accepts the email, and use it for both the row
  and the latency.
- **Failed attempts:** keep the attempt's start time, which is when the attempt was made.

**Test.** `server/crisisAlerts.test.ts` › "crisis email delivered latency". Its provider advances the clock by 5 s
before accepting. It expects `latencyMs` 5000 and a stored delivery time 5 s after firing. It fails before the fix.

The fix and test were first written in review on 2026-10-13 (local commits `aa00fbae`, `a1d36e7a`, `af02d082`)
and never reached `main`. Since then `main` split the function into `trySend` and `recordAttempt` (`5bf958bd`),
so this is a hand port, not a cherry-pick.

## Not in this PR

- **AUX-118:** record the baseline (p95 evaluation latency, email delivery success rate and p95 latency) from these metrics in an environment with traffic.
- **DR-07 (safety + architecture):** may crisis evaluation ever run asynchronously off the bus, or must it stay synchronous with only notifications going async? Owner: OWNER TO CONFIRM.
- **AUX-94 / AUX-88:** analytics-service and personalization-service, plus adaptive and personalization event types and consumers.
- **In-app delivery** has no acknowledgement (a pending row the caregiver pulls), so its success and latency cannot be measured yet.

## Definition of done for the ticket

- **CI-verified:** this PR merged with unit, system and promtool tests green.
- **Deployment-ready:** baseline recorded (AUX-118).
- **Production-verified:** the dual-run window passes against the baseline, with dated evidence.
