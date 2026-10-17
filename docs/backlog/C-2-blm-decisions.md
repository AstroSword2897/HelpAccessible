# C-2: BLM decisions from C-1 (feedback per intervention, gate at apply, evidence standard, rule-set version)

**Status:** Ticket doc (2026-10-16). Owner decisions given 2026-10-16; §3.1 dashboard shape to confirm.
**Follows:** `docs/backlog/C-1-blm-governance-conformance.md` (findings F1-F6). Branch `feat/blm-governance`
(includes C-1). Walled BLM files change here with the owner's explicit decision (owner = code owner).

## 1. Decisions (owner, 2026-10-16)

| Finding | Decision |
|---|---|
| F1 feedback attribution | Feedback is **per intervention**. It appears on the dashboard with the intervention's suggested target and next timeframe, and points the caregiver to help (RAG, Autism Speaks sources) for that intervention |
| F4 placement of a neglected recommendation | Place it the way a BCBA would handle it (§2) |
| F2 gate at apply | The care plan does not get the child's data or flags; **the gate does**. The care plan and the gate work together: the gate decides, the care plan records what it allowed |
| F3 approval standard | Follow what Autism Speaks recommends (§2) |
| F6 | Add a rule-set version |

## 2. What the sources say (2026-10-16)

**Autism Speaks: evidence-based practices for challenging behaviour.**
[Evidence-Based Practices in the Treatment of Challenging Behavior](https://docs.autismspeaks.org/evidence-based-practices)
(Ringdahl, Anderson, Bearss, Lomas Mevers, Schieltz) names 12 practices "identified as evidence-based" by
recent literature reviews:
- Antecedent Based Interventions
- Differential Reinforcement (DRA/DRI/DRO)
- Exercise
- Extinction
- Functional Communication Training
- Parent-Implemented Instruction & Intervention
- PECS
- Prompting (incl. time delay)
- Reinforcement
- Response Interruption & Redirection
- Self-Management
- Visual Supports

**Autism Speaks: how ABA is run** ([Applied Behavior Analysis](https://www.autismspeaks.org/applied-behavior-analysis),
[Parent's Guide to ABA](https://www.autismspeaks.org/sites/default/files/2018-08/Applied%20Behavior%20Analysis%20Guide.pdf)):
- a BCBA assesses and writes **specific treatment goals**;
- progress is measured with **data collected each session**;
- the behaviour analyst **regularly reviews progress with the family and adjusts goals and plans**;
- "a lack of data showing progress" is a red flag.

**What a BCBA does when caregivers do not implement a plan** (treatment-integrity literature, e.g. parent
behavioural skills training with coaching; training under real home barriers):
- assess what is getting in the way;
- train the caregiver (behavioural skills training plus coaching);
- adapt the plan to the family's context.

None of it supports repeating the same recommendation more loudly.

## 3. Design

### 3.1 F1 + F4: feedback per intervention (confirm the dashboard shape)

- **Pattern confidence comes from observations only.** The B3 outcome adjustment (child-wide boost and
  cap) is removed. Caregiver clicks are not evidence about the child's behaviour pattern.
- **Each recommended intervention gets its own feedback**, from that intervention's records only:
  - `status`: `new` (never applied), `in_plan` (applied, not yet done), `practising` (completed in the last
    7 days), or `stalled` (applied ≥ 3 times in 28 days, never completed);
  - `suggestedTarget`: the measurable goal text of its care-plan item (or the template goal if not yet
    applied);
  - `nextReviewAt`: the care-plan item's review date, or the cooldown end after a completion;
  - `lastCompletedAt`.
- **Placement (F4, BCBA approach):** a `stalled` intervention is **not escalated**.
  - It steps back: +25 priority, ranked lower (today it is -25, ranked higher).
  - It carries `reviewPrompt: "barriers"`. The card asks "What's getting in the way?" and suggests talking
    to the BCBA or trying a smaller first step.
  - A `practising` intervention keeps its place, and shows its next review time.
- **Help via RAG:** the feedback object has an `evidence` slot that RAG-1 (E1-E3) fills with Autism Speaks
  passages for that intervention when the `ragEvidence` flag is on. Until then the card shows nothing in
  that slot (ADR-015: flag off = today's output).
- Ranking stays deterministic, and every change is in the trace with a rule id
  (`FEEDBACK.stalled_step_back`, ...).

### 3.2 F2: the gate decides at apply, the care plan records

- `server/instructionalContext.ts` builds the gate's context for a child from server state only:
  `readInstructionalSafetyFlags()`, the adaptive choice cap and the child's pilot opt-in. It replaces the
  two copies in `registerInstructionalSafetyRoutes.ts`.
- `GET /api/behavior/recommendations` re-evaluates each recommendation with that context, so what is shown
  matches what apply allows (B6 still runs its own child-free evaluate; the server result is the one
  returned).
- `POST /api/care-plan/apply-recommendations`: for each selected recommendation, `evaluate()` with the
  child's context, then `commit()` (the caregiver's choice is the human review), which logs every decision
  to `instructional_decisions`. Only decisions with `applied: true` become care-plan items. The rest are
  returned in `skipped` with reason `gate_refused` and the gate's reason. The care plan receives only the
  items.

### 3.3 F3: Autism Speaks as the evidence standard

- `docs/behavior-evidence-map.md` becomes the authoritative approval record and gains an
  **Autism Speaks practice** column, mapping each intervention to one of the 12 practices or to "none".
  The mapping is **proposed** here and needs BCBA confirmation; it is not a sign-off.
- Interventions with no matching practice are shown, with the label "Not on Autism Speaks' list of
  evidence-based practices: talk to your BCBA before using". They are not presented as an evidence-based
  strategy.
- A check (`npm run check:blm-evidence`, release gate BLM-1) fails while any live row is unsigned, or
  while the gate registry claims `approved` for a row the map has not signed. It is a release gate, not a
  PR check, so development continues.

Proposed mapping (BCBA to confirm):

| Intervention | Autism Speaks practice | Note |
|---|---|---|
| PRE_TRANSITION_VISUAL_SCHEDULE | Visual Supports; Antecedent Based Interventions | |
| PAIR_ESCAPE_LOOP_WITH_REQUESTING | Functional Communication Training | |
| PRACTICE_COMMUNICATION_PHRASES | Functional Communication Training; Prompting | |
| CELEBRATE_STEADY_COMMUNICATION | Reinforcement; Differential Reinforcement | |
| REDUCE_TABLET_COMPLEXITY | Antecedent Based Interventions | task/demand modification |
| START_SHORT_LEARN_LESSON | Prompting | errorless prompting |
| PREPARE_QUIET_SPACE | Antecedent Based Interventions | environment arrangement; recovery use is not covered |
| REVIEW_SENSORY_ENVIRONMENT | Antecedent Based Interventions | environmental modification only; no sensory-specific claim |
| ENABLE_REGULATION_MODE | none (Self-Management only if the child self-initiates) | co-regulation is not on the list |
| LOG_ABC_WITH_CONTEXT_TAGS | none: data collection, not a treatment | supports the "data showing progress" standard |

### 3.4 F6: rule-set version

- `RULESET_VERSION` (`blm-ruleset-1`) in `shared/behavior/rulesetVersion.ts`, returned on every
  recommendations response and in the pipeline cache key.
- A fingerprint of the rule configuration (pattern→intervention map, base priorities, cooldowns,
  contraindications, feedback constants) is pinned in a test. Changing a rule without bumping the version
  fails CI.

## 4. Order

F6, then F2, then F1+F4 (engine, then API, then dashboard), then F3. The C-1 `it.fails` tests flip to
passing tests as each lands.

## 5. Tests (red first)

- **F6:** the version is on every response and in the cache key; the fingerprint test fails on any rule
  edit without a version bump.
- **F2:** an item the gate refuses is not inserted and is reported `gate_refused`; every applied or
  refused choice is logged in `instructional_decisions`; the gate receives the real child id and flags (a
  pilot halt is honoured).
- **F1/F4:**
  - an unrelated completion or apply changes nothing for another intervention or any pattern (C-1
    `it.fails` flip);
  - a stalled intervention ranks lower and carries the barriers prompt;
  - feedback fields come from that intervention's own records.
- **F3:** the map has a practice column for every live intervention; the check fails on unsigned rows and
  registry/map disagreement.
