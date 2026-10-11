# TEST-3 (adaptive and safety): replace assertions that restate the schema or can't fail

Part of the 2026-10-08 test upgrade (plan Step 2a). No Jira key; TO CONFIRM with the backlog owner.
Repository baseline: `origin/main` @ `92dfcad`.

## 1. Intended behaviour

| Test | Today | After |
|---|---|---|
| `communicationAlwaysAvailable` is `true` (`adaptiveEngine.test.ts` ×3, `landscapes.test.ts`, `evaluate.test.ts` ×2) | The schema field is `z.literal(true)` and the value is hard-coded, so it can never be false | `communicate` is in `allowedActions` and in `visibleModes`: Talk is actually offered |
| `maxSimultaneousChoices <= 4` (`adaptiveEngine.test.ts` ×2, `landscapes.test.ts`, `replay.test.ts`) | `.max(4)` is enforced by the schema's parse, so it can't fail | The exact cap for that state: 4 for complexity 1, 3 in the landscape and replay fixtures |
| `l123Inventory.test.ts` pace presets | `expect.any(Number)`, which also accepts NaN | Exactly `[1/3, 2/3, 1]` (complexity ÷ 3) |
| `evaluate.test.ts` banned language | Positive cases only, so an always-`true` check passes | Also asserts that every approved `INSTRUCTIONAL_EXPLANATION_TEMPLATES` entry is **not** flagged |
| `useQuietModeController.test.ts:17` | `JSON.stringify(state)` doesn't contain the event, which the return type makes impossible | `fetch` is never called while Quiet Mode turns on |

**Not changed (TO CONFIRM, owner of the learn ladder):**
- `learnLadder.test.ts:26` and `:38-39` test functions that return constants;
- `ladderSkipScoresAsFailure` has no production caller, so the "skip is not a failure" rule is
  enforced nowhere;
- a real test needs a consumer first. Faking one would be a test that proves nothing.

## 2. Governance

- **Rule 1 (Talk always reachable, blocker):** the new `communicate` assertions are what makes rule
  1 testable.
- **Rule 10:** Quiet Mode never emits overload. The full guard is AUX-128's
  `quietModeNoOverload.test.ts`; this change makes the older test honest.
- No production code changes.

## 3. Responsibilities

Test files only: `server/adaptiveEngine.test.ts`, `shared/adaptive/landscapes.test.ts`,
`shared/adaptive/replay.test.ts`, `shared/adaptive/l123Inventory.test.ts`,
`shared/instructional-safety/evaluate.test.ts`,
`client/src/hooks/learn-and-play/useQuietModeController.test.ts`.

## 4. Evidence

All 56 tests in these files pass on the real code. Each mutation fails a new assertion, and the old
assertion passed it:

| Mutation | Fails |
|---|---|
| `clampAllowedActions` no longer puts `communicate` first (`landscapes.ts`) | 2 tests in `landscapes.test.ts` |
| Choice cap formula `6 − complexity` instead of `5 − complexity` (`model.ts`) | 3 tests |
| Pace preset ÷ 4 instead of ÷ 3 | `l123Inventory.test.ts` |
| `explanationContainsBannedLanguage` always returns `true` | 16 tests in `evaluate.test.ts`, including the new negative case |
| Quiet Mode controller posts to `/api/adaptive/event` | `useQuietModeController.test.ts` |

**Process note:** this doc was written after the test edits, not before them as the
document-before-coding rule asks. It's still committed first in the history.
