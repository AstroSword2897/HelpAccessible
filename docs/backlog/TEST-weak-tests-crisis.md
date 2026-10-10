# TEST-2 (crisis): replace crisis tests that can't fail

Part of the 2026-10-08 test upgrade (plan Step 2a). No Jira key; TO CONFIRM with the backlog owner.
Repository baseline: `origin/main` @ `92dfcad`. The `crisisMetrics.test.ts` items from the review live
on the open AUX-95 branch and are handled there, not here.

## 1. Intended behaviour

| Test | Today | After |
|---|---|---|
| `crisisBehaviorInput.test.ts` "crisis input matches the recommendations pipeline" | `Array.isArray(patterns)`, then `abcEventCount >= (rn > 0 ? 1 : 0)`. `loadBehaviorRecommendations` reads the wall clock, and the fixture's August events fall outside today's 28-day window, so the second half compares 5 with 0 and passes. It has checked nothing since the dates went stale. The env var `BEHAVIOR_WINDOW_LOADER` also leaks if an assertion throws | The clock is pinned to the fixture's date. Crisis input and recommendations must report the **same** pattern ids (`A_B_HIGH_CORRELATION_ESCALATING`, `LOW_RECOVERY_RATE`, `INTERACTION_DATA_GAP`) and the same event count (5). The env var is restored in `finally` |
| `crisisRoutes.test.ts` SOS and child-signal "fires" | `deliverCrisisAlert` was called | Called once, for this child and this trigger type, with the storage |
| `crisisRoutes.test.ts` SOS and child-signal "suppressed" | `suppressedUntil` truthy | Equals the seeded rule's time, as ISO |
| `crisisRoutes.test.ts` child-signal open event | `toBeDefined()` | Matches `{ childId, triggerType: "child_safety_signal", status: "open" }` |
| `crisisRoutes.test.ts` resolve creates a suppression rule | `suppressedUntil` truthy | Equals resolve time + `SUPPRESSION_AFTER_RESOLUTION.caregiver_sos` hours, bounded by the request's start and end |

## 2. Governance

- **ADR-004 §4:** crisis stays outside the instructional gate. No production code changes here.
- **Definition of done:** each change fails on a mutation of the route or loader it covers.

## 3. Responsibilities

Test files only.

| File | Proves |
|---|---|
| `server/crisisBehaviorInput.test.ts` | Crisis evaluation sees the same patterns and counts as the caregiver recommendations |
| `server/crisisRoutes.test.ts` | Alerts go out for the right event; suppression windows are exact |

## 4. Evidence

All 18 tests in the two files pass on the real code. Each mutation below fails a new assertion, and
the old assertion passed it:

| Mutation | Fails |
|---|---|
| SOS route delivers the alert twice | "creates a new SOS event with 201" (called once) |
| SOS suppression reported one hour late | "does not fire SOS when caregiver_sos is suppressed" |
| Resolve cooldown doubled (`registerPhase4Routes.ts:943`) | "resolves escalated → resolved and creates suppression rule" |
| Crisis input drops `LOW_RECOVERY_RATE` (`crisisBehaviorInput.ts`) | "uses windowed load and returns patterns…" |

**Found while doing this:**
- The parity half of the crisis-input test had compared 5 events with 0 since its fixture dates fell
  out of the 28-day window.
- With the clock pinned, both loaders agree exactly.

## Review round (2026-10-10, PR #201)

**Finding (valid):** in `server/crisisBehaviorInput.test.ts` the `finally` block deleted
`BEHAVIOR_WINDOW_LOADER`. If it was already set to `active` or `shadow`, later code in the same
environment would choose a different loader.

**Fix:** save the original value before forcing `legacy`; in `finally`, restore it, or delete
it only if it was originally unset.

**Evidence:**
- The test passes with the variable unset and with `BEHAVIOR_WINDOW_LOADER=shadow` preset.
- The restore logic was exercised for unset, `active` and `shadow`, and each start value comes
  back unchanged.
