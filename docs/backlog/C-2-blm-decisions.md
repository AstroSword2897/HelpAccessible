# C-2: BLM decisions from C-1 (feedback per intervention, gate at apply, evidence standard, rule-set version)

**Status:** Implemented on `feat/blm-governance` (2026-10-16): F6, F2, F1+F4 (engine, API, dashboard card), F3 release check. Dashboard shape confirmed by the owner (simpler and more polished for parents).
**Follows:** `docs/backlog/C-1-blm-governance-conformance.md` (findings F1-F6). Branch `feat/blm-governance`
(includes C-1). Walled BLM files change here with the owner's explicit decision (owner = code owner).

## 1. Decisions (owner, 2026-10-16)

| Finding | Decision |
|---|---|
| F1 feedback attribution | Feedback is **per intervention**. It appears on the dashboard with the intervention's suggested target and next timeframe, and points the caregiver to help (RAG, Autism Speaks sources) for that intervention |
| F4 placement of a neglected recommendation | Place it the way a BCBA would handle it (§2) |
| F2 gate at apply | The care plan does not get the child's data or flags; **the gate does**. The care plan and the gate work together: the gate decides, the care plan records what it allowed |
| F3 approval standard | Follow what Autism Speaks recommends; the evidence comes through RAG, not hard-coded (§3.3, revised) |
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

### 3.3 F3: Autism Speaks evidence through RAG; the map is the approval record

Revised 2026-10-16 (owner): **no hard-coded Autism Speaks mapping.** A first version that mapped each
intervention to Autism Speaks' list of practices in code was removed. Autism Speaks content (the majority
of behavioural-support evidence) reaches caregivers through the RAG layer, as the plan specifies:
- RAG-1 rules E1-E3 attach cited passages, cautions, or "no source evidence" to each recommendation.
- They come from passages a person has tagged to that intervention, from sources whose permission is
  recorded (ADR-015 §7; plan E.9: nothing from Autism Speaks is ingested before written permission).
- RAG never changes which intervention is recommended or its order.
- On the dashboard card this is the "Help from sources" slot, filled when the `ragEvidence` flag is on.

What F3 keeps, independent of RAG:
- `docs/behavior-evidence-map.md` is the authoritative approval record for BLM rules.
- `npm run check:blm-evidence` (release gate BLM-1) fails while any live row is unsigned or below
  Moderate, or while the gate registry marks a strategy `approved` that the map has not signed. It reports
  20 problems today (9 unsigned live rows, 2 Emerging strengths, 9 registry approvals ahead of the map). It
  is a release check, not a PR check.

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
- **F3:** the release check fails on unsigned rows, sub-Moderate strength and registry/map disagreement, and
  passes once every live row is signed. Source evidence is tested in RAG-1.
