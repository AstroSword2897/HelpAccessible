# AUX-97: Add additive forecasting model (plateau/regression risk)

Jira: Task · Medium · In Progress · labels: analytics, ml, phase-6.
Repository baseline: `main` @ `9167fcc`.

## Acceptance criteria vs. the repository

| Criterion | Evidence | Status | Action |
|---|---|---|---|
| (description) A separate model writes a new field, such as `forecasted_plateau_risk` | No forecast code exists | Blocked (DR-08) | — |
| (description) Detection and pattern matching stay deterministic | `pipeline.golden.test.ts`, matcher equivalence tests | Satisfied today | Keep green |
| (AC) "Every existing recommendation can still be traced to a specific deterministic rule" | `pipeline.test.ts:13-33`; the new test checks it with forecast fields present | Satisfied, with a test that has forecast fields present | — |
| (AC) "The forecasting field is additive and does not alter any existing recommendation's confidence score" | **New:** `shared/behavior/engine/forecastInvariance.test.ts` | Guarded in advance; the field itself is not built | Keep the test when the model lands |

## What this PR does (one test file and this doc; no application change)

- **`forecastInvariance.test.ts`:**
  - It gives every detected pattern forecast-shaped fields before scoring, in four shapes: risk 0,
    risk 1, risk varying per pattern, and a nested `forecast` object.
  - It runs the whole pipeline over the 8 golden-master fixtures, in four settings:
    - legacy matchers;
    - registry matchers;
    - registry matchers with outcome feedback and a caregiver context in which every intervention
      was recently completed and shown;
    - legacy matchers with that same feedback and context.
  - It checks that, once the injected fields are stripped, the whole result is identical: scored
    patterns, inferences, recommendations (their `effectivePriority`, order and triggering
    patterns), suppression, trace and the clinician-review flag. Stage timings are excluded.
  - It also checks:
    - every recommendation still traces to a `PATTERN→INTERVENTION` rule;
    - the injected field really reached the pipeline;
    - the corpus produces recommendations, so the comparison isn't empty.
- **Mutation evidence:** each of these fails the test:
  - a priority that reads the forecast (2 shapes fail; risk 0 rightly doesn't);
  - a nested forecast that suppresses a recommendation;
  - scoring confidence scaled by a forecast read from the incoming pattern.

## Constraints this sets for the model (for F-3, after DR-08)

1. **Don't write the forecast onto pattern objects.**
   - The server returns the pipeline's pattern objects to caregivers without a schema pass:
     `pipelineResultToRecommendations` (`server/behaviorPipelineCache.ts`) feeds `res.json` in
     `GET /api/behavior/recommendations`.
   - The test shows an attached field survives into `result.patterns`.
   - So a forecast written there would reach every caregiver, whatever DR-08 decides about who may
     see it.
   - Store it in a separate column or table (as AUX-97's own plan says) and expose it through its
     own, access-checked route.
2. **Scoring copies only known fields**, so it never sees an attached forecast. `scorePatterns`
   builds instances through `detectedPatternToInstance`. Code that reads the raw pattern, as the
   recommendation rules do, could see one, and the test covers that.
3. **Keep a static guard.**
   - After DR-08 names the forecast symbol, add a CI check that `interventionRules.ts`,
     `recommendations.ts` and `scorePatterns.ts` never import it, with a negative fixture (AUX-97
     F-3).
   - This test proves behaviour; the guard prevents the import.

## Decision for owners (TO CONFIRM)

- **DR-08 (clinical / safety):**
  - Is a child-level plateau or regression forecast an allowed output at all?
  - If so, which observable target defines "plateau"? For example, a slope over
    `observable_independent_accuracy` or an independence rate (AUX-129b).
  - Who may see it (clinician only, or caregivers too), and how is it labelled as non-diagnostic?
  - Recommendation: it must be an observable target. The evidence doesn't settle the clinical
    question.

## Definition of done for the ticket

- This PR merged with the test green in CI (`npm test`).
- DR-08 answered.
- After DR-08:
  - the forecast is stored separately from patterns;
  - the static guard (F-3) is in place;
  - this test still passes, with the real field added to `FORECASTS`.
