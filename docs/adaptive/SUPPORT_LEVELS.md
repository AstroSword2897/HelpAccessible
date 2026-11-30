# Adaptive UI support levels (Gate 3): intended behaviour

PR 3 of the PR #278 review split. It moves Om Patel's adaptive commit (`a4976b0`, "connect bidirectional support to tablet UI") out of #278, and applies the owner review's Gate 3 change requests.

## Intended behaviour

| Area | Behaviour |
|---|---|
| **Support level** | `supportLevelUi(baseline, runtime)` gives level 1 (independent), 2 (guided) or 3 (step-by-step). Live performance moves it **at most one step** from the assessed baseline, so a single event can't transform the whole surface. |
| **Caregiver settings are limits** | `instructionalSupportForLevel(configured, level)` never sets `waitTimeMsBeforePrompt` **below** the caregiver's configured value, and never sets `maxPromptsPerItem` **above** it. |
| **Level 3** (more help) | Uses the caregiver's settings unchanged. #278 halved the wait at Level 3, which overrode the caregiver's setting despite the code comment; that is removed. Showing prompts sooner than the caregiver chose would need the caregiver's own approval, which is not built. |
| **Level 2** | Uses the caregiver's settings unchanged. |
| **Level 1** (less help) | May lengthen the wait, up to 1.5× and capped at 60 s (the schema maximum, so never below the configured wait), and uses at most one prompt per item. |
| **Baseline** | The server's level (adaptive UI contract), then the latest assessment's, then **Level 2**. With no assessment the tablet uses Level 2, as on `main` (owner decision, 2026-11-21). #278's mapping from enrolment complexity (`4 − complexity`, which put most unassessed children on Level 3) is not used. |
| **Statelessness** | The output depends only on the target level and the caregiver's settings, never on the previous level. An abrupt 1 → 3 or 3 → 1 change gives exactly what that level gives from a standing start. |
| **Talk** (INV-1) | Talk and My World receive the level only to adjust presentation (`data-adaptive-template`, `data-prompting-level`). With no level supplied, Talk renders at the default (Level 2). Talk never waits on or depends on the BLM or on adaptive state to be usable. |

## Governance
- **Not behind the BLM wall:** `shared/adaptive/` and the tablet panels are outside it, so no rule-set bump.
- **No clinical logic changes,** as Gate 3 requires: "Do not change clinical logic".
- **Tests** (Gate 3 "transition matrix tests"):
  - a matrix over every baseline level 1–3 × runtime adjustment (−1, 0, +1);
  - every from/to pair of levels;
  - abrupt changes;
  - the caregiver-limit invariant over wait times 0–60,000 ms and prompts 0–8.

## Responsibilities

| Module | Responsibility |
|---|---|
| `shared/adaptive/supportLevelUi.ts` | Decide the level and apply it within the caregiver's limits |
| `client/src/pages/child/tablet/LearnModePanel.tsx` | Use the effective instructional support for lessons |
| `client/src/pages/child/tablet/{TalkModePanel,MyWorldPanel}.tsx` | Present the level; never gate Talk on it |
| `client/src/pages/child/ChildTablet.tsx` | Compute the level once and pass it down |
