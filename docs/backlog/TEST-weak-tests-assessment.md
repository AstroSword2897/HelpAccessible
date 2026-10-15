# TEST-4 (assessment): pin shadow-scoring outputs and add PCM known answers

Part of the 2026-10-08 test upgrade (plan Step 2a). No Jira key; TO CONFIRM with the backlog owner.
Repository baseline: `origin/main` @ `92dfcad`.

## 1. Intended behaviour

| Test | Today | After |
|---|---|---|
| `shadowScoring.test.ts` "returns ok:false on empty responses" | `ok === true \|\| ok === false`: always true | Pins what happens: `ok: true`, `estimatorStatus: "no_items"`, `itemsUsed: 0`, `shadowSupportLevel: null`, `standardError: null`. Today `theta` is reported as `0` (see §2) |
| `shadowScoring.test.ts` `cutpointVersion` | `toBeTruthy()` | Equals `CUTPOINT_VERSION` |
| `shadowScoring.test.ts` "Invariant A" `toHaveProperty("theta")` | Checks only that the property exists | θ is a finite number below 0 for a single lowest-category response. Invariant A itself (no θ in the route's response) is a route-level concern, already stated at `registerAssessmentRoutes.ts:163` |
| `pcm.test.ts` | Directional and structural checks only | **Known answer**, computed by hand from the PCM definition (not from the code): at θ = 0, b = 0, steps [−0.5, 0.5], the category weights are 1 : e^0.5 : 1. So P = [1, e^0.5, 1] / (2 + e^0.5), the expected score is exactly 2, and information = Var(X) = (1·P₁ + 4·P₂ + 9·P₃) − 4 |

## 2. Governance (TO CONFIRM, psychometrics / clinical owner)

- **With no responses, the shadow payload reports `theta: 0`**, stored to `shadow_scores.theta` (as
  "0"), alongside `estimatorStatus: "no_items"` and `standardError: null`.
- A θ of 0 from no answers looks like a real estimate to anyone reading the table without the
  status column. That's the same family as the review's "real classifications from non-answers".
- The test pins today's value so any change is deliberate. Whether θ should be `null` there is the
  owner's decision.

## 3. Responsibilities

Test files only: `server/assessment/shadowScoring.test.ts`,
`shared/assessment/psychometrics/pcm.test.ts`.

## 4. Evidence

- **Real code:** 12 / 12 tests pass in the two files.
- **Mutation:** flipping the sign of the second step in `categoryProbabilities` (`pcm.ts`) fails
  the 3 new known-answer tests. The 7 existing directional tests in `pcm.test.ts` all pass it.
- **`shadowScoring.test.ts`:** the changes replace a tautology and a truthiness check with exact
  values, so any change to those outputs fails by construction. They weren't separately
  mutation-tested.
- **A correction while writing the tests:** a rounded hand value for the information (0.548116) was
  off in the fifth decimal. The test compares the code with the formula computed from P, which
  passed, plus the exact decimal 0.548137.

## Review round (2026-10-10, PR #199)

**Finding (valid):** the empty-responses test in `server/assessment/shadowScoring.test.ts`
asserts `ok: true` but was still titled "returns ok:false", so reports described the opposite
contract.

**Fix:** renamed to "returns ok:true with a no_items estimate on empty responses rather than
throwing". The assertions are unchanged, and the file's tests pass.
