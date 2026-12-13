# Toolkit priority: one canonical importance per intervention (blm-ruleset-10)

**Status:** intended behaviour, written before the code. Owner decisions recorded 2026-12-12.
**Ordering status:** **provisional.** The priorities below are implementation defaults seeded from the legacy
rules. They are **not** clinically validated and **not** clinician-endorsed. Nothing may describe them as either
until each entry is approved.

**Operational status:** **active.** The ten values decide the order now. "Unconfirmed" is a governance status, not
an execution switch: no code reads it to disable, block or change the ordering. Approval records a clinician's
endorsement of a value. It does not switch the value on, and approving one changes no behaviour.

## 1. The problem
B6 (`evaluateInterventionRecommendations`, `shared/behavior/interventionRules.ts`) ranked interventions by one
number:

```
effectivePriority = basePriority + severityBoost + round((1 - confidence) × 10) + feedback.priorityAdjustment
```

- **Pattern-specific importance:** `basePriority` lived on each pattern→intervention rule, so one intervention had
  up to three importances. For example, `ENABLE_REGULATION_MODE` was 50, 65 or 130 depending on which pattern
  fired.
- **Urgency rewrote importance:** `severityBoost` (+0 action, +15 watch, +30 info) could move a less important
  intervention above a more important one.
- **Confidence rewrote importance:** `round((1 - confidence) × 10)` (+0 to +10) did the same.
- **Outcome feedback rewrote importance:** a stalled intervention added +25 (`OutcomeCalibration.stalledStepBack`).
- **Ties were unordered:** the sort compared that one number only, so equal values kept the input pattern order.

## 2. Owner decisions (2026-12-12)
1. **Source of toolkit priority:** a repo-owned table, one entry per intervention id. It is seeded from each
   intervention's lowest (most important) legacy `basePriority`.
   - Every entry starts **unconfirmed**, with `approvedBy` and `approvedOn` empty, until the owner or a clinician
     approves it. Unconfirmed entries are used exactly as written; approval is not a precondition for running them.
   - This is a controlled migration, not a claim that the legacy minimums are the clinically correct ranking.
   - No source evidence (Autism Speaks or any RAG source) sets or informs these numbers (ADR-015, D6).
2. **Ordering:** toolkit priority first. Urgency, then confidence, then outcome feedback, then intervention id only
   break ties.
3. **Outcome feedback:** reported as its own attribute. It is used only as the tie-break after confidence.

| Intervention | Toolkit priority | Legacy `basePriority` by pattern | Status |
|---|---|---|---|
| REDUCE_TABLET_COMPLEXITY | 40 | SEVERITY_RISING 40, HIGH_PROMPT_DEPENDENCY 95 | Unconfirmed |
| PRE_TRANSITION_VISUAL_SCHEDULE | 50 | A_B_HIGH_CORRELATION 100, A_B_HIGH_CORRELATION_ESCALATING 50 | Unconfirmed |
| ENABLE_REGULATION_MODE | 50 | SEVERITY_RISING 50, LOW_RECOVERY_RATE 65, REGULATION_REQUESTS_FREQUENT 130 | Unconfirmed |
| PREPARE_QUIET_SPACE | 55 | A_B_HIGH_CORRELATION_ESCALATING 60, LOW_RECOVERY_RATE 55 | Unconfirmed |
| PAIR_ESCAPE_LOOP_WITH_REQUESTING | 70 | A_B_HIGH_CORRELATION 120, A_B_HIGH_CORRELATION_ESCALATING 70 | Unconfirmed |
| LOG_ABC_WITH_CONTEXT_TAGS | 80 | SEVERITY_RISING 80, HIGH_CONTEXT_TAG_LOAD 100 | Unconfirmed |
| START_SHORT_LEARN_LESSON | 85 | HIGH_PROMPT_DEPENDENCY 85 | Unconfirmed |
| REVIEW_SENSORY_ENVIRONMENT | 90 | HIGH_CONTEXT_TAG_LOAD 90, REGULATION_REQUESTS_FREQUENT 140 | Unconfirmed |
| PRACTICE_COMMUNICATION_PHRASES | 110 | LOW_RECOVERY_RATE 110 | Unconfirmed |
| CELEBRATE_STEADY_COMMUNICATION | 200 | SEVERITY_EASING 200, ENGAGEMENT_STEADY 220 | Unconfirmed |

The code records these legacy values as each entry's seed provenance.

## 3. Intended behaviour
**Eligibility (unchanged):** patterns decide which interventions qualify, never how important they are.
- A pattern→intervention rule still fires only for its pattern.
- `blockedWhenPatterns` still suppresses.
- Each rule's own `cooldownHours` still suppresses (the cooldown stays per rule).
- `contraindications` still apply between selected interventions.
- `maxRecommendations` still caps the list.

**Attributes reported on each recommendation:**
- `toolkitPriority`: the intervention's entry in the table. The same intervention has the same value whichever
  pattern fired.
- `toolkitPriorityStatus`: `unconfirmed` or `approved`.
- `effectivePriority`: kept for the HTTP contract. It now **equals** `toolkitPriority` and never includes urgency,
  confidence or feedback.
- `urgency`: the most urgent severity (`action` > `watch` > `info`) among the patterns that triggered it.
- `confidence`: the highest confidence among the patterns that triggered it.
- `feedbackAdjustment`: the outcome-feedback ordering weight (+25 when stalled, else 0). It is 0 when outcome
  feedback is off; the `feedback` object is unchanged and still attached only when feedback is on.

**Order:** recommendations are sorted by, in order:
1. `toolkitPriority`, ascending (lower is more important).
2. `urgency`: action, then watch, then info.
3. `confidence`, descending.
4. `feedbackAdjustment`, ascending (a stalled intervention goes after an equal one that is not stalled).
5. `interventionId`, ascending, so the order is fully deterministic.

**Consequences, stated plainly:**
- A severity or confidence change can never move an intervention above one with a lower (more important) toolkit
  priority. It only reorders interventions with equal toolkit priority.
- A stalled intervention no longer drops below a less important one. It steps back only behind equal-priority
  interventions, and it still asks what is in the way (`feedback.status: "stalled"`, `reviewPrompt: "barriers"`).
- **Contraindicated pairs can resolve the other way, because the more important one is selected first.** Known
  case: `HIGH_PROMPT_DEPENDENCY` alone.
  - Before: `START_SHORT_LEARN_LESSON` (85) was selected and `REDUCE_TABLET_COMPLEXITY` (95 for that pattern) was
    suppressed.
  - After: `REDUCE_TABLET_COMPLEXITY` (40) is selected and `START_SHORT_LEARN_LESSON` is suppressed.
  - The contraindication rule itself is unchanged.

**Unchanged:**
- the safety gate (`evaluate()` on every selected intervention, ADR-004);
- `requiresHumanReview: true` and `applied: false` on every recommendation;
- per-pair, per-version clinical sign-off (A-12), and production refusing unsigned pairs;
- the crisis path (feedback off).

## 4. Governance
- **Rule-set version:** bumped to `blm-ruleset-10` (`8` is reserved). The fingerprint covers the toolkit priority
  numbers, so changing a priority needs a new version.
  - Approval metadata (`status`, `approvedBy`, `approvedOn`) is not in the fingerprint. Approving a priority
    doesn't change what the code does; the per-pair sign-off already pins each version.
- **BLM wall:** the table lives at `shared/behavior/engine/toolkitPriority.ts`, inside the wall (CODEOWNERS and
  `ci-*-blm-untouched`).
  - This change adds an entry to `release/blm-wall-exceptions.json` for `blm-ruleset-10`, with `approvedBy` empty.
    Only the owner fills it.
- **Sign-off packet:** `scripts/blm-signoff-packet.ts` shows each pair's toolkit priority and its status.
  - A header states whether the ordering is **provisional** (any entry unconfirmed) or **approved** (every entry
    approved).
  - Each unconfirmed entry is labelled "provisional implementation default, not clinically validated".
  - No script fills `approvedBy`.
- **Three separate permissions.** They are recorded in different places, and none stands in for another:
  | Permission | Where it is recorded | Who records it | What it allows |
  |---|---|---|---|
  | Change the protected BLM files for this rule set | `approvedBy` on the `blm-ruleset-10` entry in `release/blm-wall-exceptions.json` | the owner (CODEOWNERS) | the wall guard lets the four listed files differ from `main` |
  | Show a pattern→intervention pair to families in production | `release/blm-signoffs.json`, per pair and per version (A-12) | the owner, after a BCBA signs | production stops refusing that pair |
  | Endorse a toolkit priority value clinically | `status`, `approvedBy`, `approvedOn` in `toolkitPriority.ts` | the owner or a clinician | nothing at runtime; the packet's ordering status reads APPROVED once all ten are approved |
  - The wall guard reads only the first. It never reads a priority's status, so an unconfirmed priority cannot block
    integration and a filled wall entry does not claim clinical approval.
- **Not in the strategy registry.** `shared/instructional-safety/strategyRegistry.ts` is keyed by strategy, and two
  strategies each cover interventions with different priorities (`break_offer`: ENABLE_REGULATION_MODE 50 and
  PREPARE_QUIET_SPACE 55; `sensory_reduction`: REDUCE_TABLET_COMPLEXITY 40 and REVIEW_SENSORY_ENVIRONMENT 90). The
  registry is also the instructional-safety gate's review record (ADR-004 instructional safety), outside the BLM
  wall and outside the rule-set fingerprint. The priority therefore stays per intervention in `toolkitPriority.ts`.
  A test checks that the catalog, the toolkit table, the strategy map and the registry's `sourceIds` cover the same
  ten interventions.
- **Wording:** no product or packet text may call these priorities clinically validated or clinician-endorsed
  while any entry is unconfirmed.
- **ADR-015, ADR-016, A-10:** unchanged. RAG evidence is still not an input to selection.

## 5. Responsibilities
| File | Owns | Does not own |
|---|---|---|
| `shared/behavior/engine/toolkitPriority.ts` (new) | The per-intervention table; its schema (approval fields consistent with status); seed provenance; `toolkitPriorityOf`, `toolkitOrderingStatus` | Which interventions are eligible; urgency; confidence |
| `shared/behavior/interventionRules.ts` | Eligibility (rules, guards, cooldowns, contraindications); the reported attributes; the five-key order. `basePriority` is removed from the rule schema | Importance values (it reads the table) |
| `shared/behavior/engine/outcomeCalibration.ts` | The feedback status and its ordering weight. Comment only: the weight is a tie-break, not added to importance | Ranking |
| `shared/behavior/rulesetVersion.ts` | `blm-ruleset-10` and its fingerprint | — |
| `test/conformance/rulesetVersion.test.ts` | The fingerprint now includes the toolkit priority numbers | — |
| `scripts/blm-signoff-packet.ts` | Showing toolkit priority and its status; the provisional/approved header | Writing sign-offs or approvals |
| `contracts/http/behaviorRecommendations.schema.json` | Regenerated for the new optional fields | — |
| `shared/behavior/interventionCatalog.ts` | Comment only: points each intervention to its toolkit priority and strategy | Importance |
| `shared/behavior/interventionToolkit.test.ts` (new) | Catalog, toolkit table, strategy map and registry `sourceIds` cover the same interventions; the registry carries no priority | — |

## 6. How we'll know it works
- **New tests:**
  - urgency, confidence and feedback never reorder interventions with different toolkit priorities (every severity
    and a confidence grid, every pattern combination of up to two patterns);
  - urgency and confidence don't change `toolkitPriority` or `effectivePriority`;
  - each tie-break step decides in the documented order;
  - the same intervention has the same priority whichever pattern fired;
  - the table covers every catalog intervention exactly once, every entry is unconfirmed with empty approval
    fields, and each seed equals the minimum of its recorded legacy values;
  - the schema refuses `approved` without `approvedBy`/`approvedOn`, and `unconfirmed` with them;
  - the packet says "provisional" and "not clinically validated" while any entry is unconfirmed.
  - the packet says the values are in use now and that approval does not switch them on;
  - the catalog, toolkit table, strategy map and registry agree on the ten interventions.
- **Existing tests:** those that pinned the old arithmetic are updated to the decided behaviour. Each update is
  listed in the PR with its reason: stalled +25, and the contraindication winner under HIGH_PROMPT_DEPENDENCY.
- **Before/after comparison:** every single pattern and every two-pattern combination, listing each order or
  selection change, for the sign-off review.
- **Mutation checks:**
  - adding severity or confidence back into the sort key must fail the new tests;
  - so must letting a rule-level priority override the table;
  - so must dropping a tie-break step.

## 7. Before/after comparison (measured 2026-12-12)
Every single pattern and every two-pattern combination of the 9 patterns that map to interventions. Each was run
at every urgency mix and at confidence 0.5 and 0.9, with no feedback and no cooldowns. That is 1,350 cases, run on
`blm-ruleset-9` and then on `blm-ruleset-10`.

| Result | Cases |
|---|---|
| Same interventions, same order | 518 |
| Same interventions, different order | 574 |
| Different interventions selected | 258 |
| Only the suppressed list changed | 0 |

**Selection changes.** All 258 are the `HIGH_PROMPT_DEPENDENCY` contraindication described in section 3, in every
combination where `HIGH_PROMPT_DEPENDENCY` is present without `SEVERITY_RISING`. `REDUCE_TABLET_COMPLEXITY` is now
selected and `START_SHORT_LEARN_LESSON` is suppressed. With `SEVERITY_RISING` present, `REDUCE_TABLET_COMPLEXITY`
was already selected, so nothing changes there.

**Order changes on a single pattern.** Three of the nine single patterns change order:

| Pattern | blm-ruleset-9 | blm-ruleset-10 |
|---|---|---|
| `HIGH_CONTEXT_TAG_LOAD` | REVIEW_SENSORY_ENVIRONMENT > LOG_ABC_WITH_CONTEXT_TAGS | LOG_ABC_WITH_CONTEXT_TAGS (80) > REVIEW_SENSORY_ENVIRONMENT (90) |
| `LOW_RECOVERY_RATE` | PREPARE_QUIET_SPACE > ENABLE_REGULATION_MODE > PRACTICE_COMMUNICATION_PHRASES | ENABLE_REGULATION_MODE (50) > PREPARE_QUIET_SPACE (55) > PRACTICE_COMMUNICATION_PHRASES (110) |
| `HIGH_PROMPT_DEPENDENCY` | START_SHORT_LEARN_LESSON | REDUCE_TABLET_COMPLEXITY (40) |

**Order changes in combinations.** The order now follows the table, whatever the urgency:
- `REDUCE_TABLET_COMPLEXITY` (40) is always first when it is eligible. Before, `SEVERITY_RISING` at `info` could
  place it fourth.
- `ENABLE_REGULATION_MODE` and `PRE_TRANSITION_VISUAL_SCHEDULE` (both 50) come before `PREPARE_QUIET_SPACE` (55).
  Between the two of them, urgency decides first, then confidence, then the ID.
- `LOG_ABC_WITH_CONTEXT_TAGS` (80) comes before `REVIEW_SENSORY_ENVIRONMENT` (90).
- `PAIR_ESCAPE_LOOP_WITH_REQUESTING` (70) comes before `LOG_ABC_WITH_CONTEXT_TAGS` and `REVIEW_SENSORY_ENVIRONMENT`.

Every change above follows from the provisional values. If a clinician changes a value, the order changes with it.
Each value stays unconfirmed until approved.
