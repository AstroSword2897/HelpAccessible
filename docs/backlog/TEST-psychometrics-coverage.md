# TEST-6 (coverage): first tests for the CAT session, its replay and the grid posterior

Part of the 2026-10-08 test upgrade (plan Step 2b). No Jira key; TO CONFIRM with the backlog owner.
Repository baseline: `origin/main` @ `92dfcad`.

## 1. Intended behaviour (what the new tests prove)

- **`cat/posterior.ts`:**
  - **`createPriorPosterior`:** weights sum to 1; the prior mean is 0; the SD is close to 1 (an
    N(0,1) prior on the θ grid).
  - **`updatePosterior`, known answer:** on a two-point grid [−1, 1] with equal prior weight, one
    top-category response to an item with b = 0 and steps [−0.5, 0.5] moves the weight on θ = 1 to
    P₃(1) / (P₃(1) + P₃(−1)) ≈ 0.8808. P₃ is computed in the test from the PCM definition
    (z₂ = θ − b − δ₁, z₃ = z₂ + θ − b − δ₂), not by calling the code.
  - **`posteriorMoments`:** grid [−1, 0, 1] with weights [¼, ½, ¼] gives mean 0 and SD √½.
  - **Today's behaviour, pinned as TO CONFIRM:** when every log-weight is non-finite (for example a
    NaN difficulty), the posterior silently resets to uniform weights. Accumulated evidence is
    discarded and no status records it.
- **`cat/catSession.ts`:**
  - **`createCatSession`:** status `continue`, nothing administered.
  - **`applyResponse`:**
    - appends the item and response and counts the domain;
    - moves the posterior;
    - leaves the previous session unchanged (immutability).
  - **Stopping:** a bank smaller than `CAT_MIN_ITEMS` ends in `bank_exhausted_below_min`. After a
    terminal status, `applyResponse` returns the session unchanged and `nextItem` returns `null`.
  - **`sessionEstimate`:** the same θ as `estimateRaschTheta` on the same responses.
- **`cat/replayCatOnFixedForm.ts`** (what `registerAssessmentRoutes.ts:209-222` calls):
  - a full recorded form of 9 items replays to `stopped_min_met_bank_exhausted`, administering all 9;
  - a form of 3 items ends in `bank_exhausted_below_min`;
  - **pinned as TO CONFIRM:** a recorded response missing for the first selected item ends the
    replay with `bank_exhausted_below_min` too. A missing answer and a too-small bank can't be told
    apart in `estimatorStatus`.

## 2. Governance

- No production change. The two "pinned as TO CONFIRM" behaviours are decisions for the
  psychometrics and clinical owner (AUX-81/82), not bugs to fix here.

## 3. Responsibilities

| New file | Covers |
|---|---|
| `shared/assessment/psychometrics/cat/posterior.test.ts` | `createPriorPosterior`, `updatePosterior`, `posteriorMoments` |
| `shared/assessment/psychometrics/cat/catSession.test.ts` | `createCatSession`, `nextItem`, `applyResponse`, `sessionEstimate` |
| `shared/assessment/psychometrics/cat/replayCatOnFixedForm.test.ts` | `replayCatOnFixedForm` |

## 4. Evidence

- **Real code:** all 25 tests in `shared/assessment/psychometrics/cat` pass, 11 of them new.
- **Mutations:**
  - `updatePosterior` ignoring the likelihood fails the known-answer test;
  - `applyResponse` sharing the previous session's domain counts (no copy) fails the immutability
    test.
- **Both TO CONFIRM behaviours are pinned:** the silent uniform reset, and a missing answer read as
  `bank_exhausted_below_min`. Changing either now needs a deliberate test update.
