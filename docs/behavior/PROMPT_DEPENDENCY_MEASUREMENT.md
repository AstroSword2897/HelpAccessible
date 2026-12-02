# HIGH_PROMPT_DEPENDENCY: count lessons, not prompts

Status: proposed with the V1 readiness audit fixes (2026-12-02). Walled BLM change: rule set `blm-ruleset-10`, wall
exception with `approvedBy` left empty **for the owner to fill**.

## 1. The defect

The child tablet emits `prompt_started` when a lesson starts **and again for every next prompt**, and one
`prompt_completed` when the lesson ends (`client/src/pages/child/ChildTablet.tsx`). The rule
(`shared/behavior/patternDetection.ts`) divided completions by every `prompt_started`. A child who finishes every
three-prompt lesson scores 1/3, under the 0.5 limit, and gets a false "high prompt dependency" pattern. The payloads
did not say which start was a lesson start, so the data could not be read correctly either.

## 2. Intended behaviour

- **Events.** `prompt_started` carries `promptIndex` (0 for the lesson's first prompt) and `lessonPromptCount`.
  `prompt_completed` is unchanged: one per finished lesson.
- **Units.** A lesson start is a `prompt_started` with `promptIndex === 0`. A later prompt (`promptIndex > 0`) is not a
  lesson start. A lesson completion is a `prompt_completed`.
- **Rule.** Fires when lesson starts ≥ `promptStartsMinCount` and completions ÷ lesson starts <
  `promptCompletionRatioMax` (thresholds unchanged). An interrupted lesson is a start without a completion and counts
  against the ratio, as intended.
- **Older events.** A `prompt_started` without `promptIndex` (recorded before this change) cannot be classified. If
  the window holds any, the rule does not fire: it abstains rather than guess. Such events age out of the window.
- **Wording.** The summary names lesson starts and lesson completions.

## 3. Governance

- Walled files: `shared/behavior/patternDetection.ts`, `shared/behavior/rulesetVersion.ts`. Rule set
  `blm-ruleset-10`; the intervention map, feedback calibration and thresholds are unchanged, so the fingerprint is
  unchanged. The wall exception lists the paths with `approvedBy` empty for the owner.
- `metrics.tabletEngagement.promptStarts` keeps counting every prompt start (other readers use it);
  `lessonStarts` and `unclassifiedPromptStarts` are added.

## 4. Tests

- A three-prompt lesson started and completed three times → no pattern (was a false positive).
- Lessons started and abandoned → the pattern fires on lesson starts.
- A lesson interrupted after its second prompt counts as one start, no completion.
- Any `prompt_started` without `promptIndex` in the window → the rule abstains.
