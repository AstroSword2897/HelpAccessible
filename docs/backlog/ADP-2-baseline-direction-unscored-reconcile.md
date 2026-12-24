# ADP-2: adaptive baseline direction, unanswered domains, reconcile and overload (owner decisions 2026-12-21)

Follows AV-01 (`docs/verification/AV-01-adaptive-state.md`). AV-01 verified that the code does what it is written to
do. These are the places where the owner decided it should do something else.

## 1. Problems
1. **The score direction is reversed for three fields.** Assessment answers mean 1 = "Limited / rarely",
   2 = "Sometimes / emerging" and 3 = "Often / consistently" (`client/src/pages/assessment/SkillAssessment.tsx`).
   `deriveAdaptiveStateFromBaseline` turns a score s into `(4 − s) / 3` for every field. So a child whose communication
   is limited (1) starts with communicationAccess **1.0**, and one who communicates consistently (3) with **0.33**.
   The same happens for regulationStability (social) and interactionTolerance (play). Consequences:
   - the structured Talk layout (communicationAccess < 0.2) can never start for the children it is meant for;
   - help-level fading (communicationSuccessRate ≥ 0.85) can begin at once for a child with limited communication.

   executiveFunctionSupportNeed (adaptive) is a *need*, so `(4 − s) / 3` is right for it, and it stays.
2. **An unanswered domain counts as 2** (the middle answer). The child's state is then built from an answer nobody
   gave (AV-01 Q3).
3. **Reconcile drops what the child earned on Talk.** When the assessment changes, `reconcileAdaptiveStateWithBaseline`
   replaces communicationAccess with the new baseline value, losing the gains from Talk taps (AV-01 Q4).
4. **An overload reading can lower sensory load.** The channel is set to the reading, so a low-severity log right
   after a high one lowers the load from 0.85 to 0.35 (AV-01 Q5).

## 2. Owner decisions (2026-12-21, verbatim where given)
- **Direction:** "Fix it". A limited answer gives low access, stability and tolerance.
- **Unanswered domain:** "for an unanswered domain mark it for review later and do not include it for
  consideration".
- **Reconcile:** "yes the communicatin progress in playtime is not kept however the progress within the logs on the
  aac are kep[t]".
- **Overload:** "Should a sensory-overload reading only ever raise the load? yes".
- **Rounding:** values stay unrounded ("that is preferred").

## 3. Intended behaviour
### 3.1 Baseline (`deriveAdaptiveStateFromBaseline`)
| Field | From | Score 1 | Score 2 | Score 3 | Unanswered |
|---|---|---|---|---|---|
| communicationAccess | communication | 1/3 | 2/3 | 1 | 0.5, unscored |
| regulationStability | social | 1/3 | 2/3 | 1 | 0.5, unscored |
| interactionTolerance | play | 1/3 | 2/3 | 1 | 0.5, unscored |
| executiveFunctionSupportNeed | adaptive | 1 | 2/3 | 1/3 | 0.5, unscored (unchanged direction) |

Everything else is unchanged:
- pace comes from complexity;
- transitionReadiness and the choice cap come from the support level, which `computeSupportLevel` already works out
  from the answered domains only;
- sensory values come from the settings.

### 3.2 "Not included for consideration"
- **The state lists the placeholder fields.** The new optional field `unscoredFields` holds the fields that are
  placeholders. Stored states without it are read as having none, so no migration is needed.
- **Policy rules skip them.** A rule whose condition reads an unscored field does not fire, and its trace step says
  `reason: "unscored"`.
- **The help-level metrics leave them out.** `computeAdaptiveMetrics` averages only scored terms.
  `communicationSuccessRate` is 0.5 while communicationAccess is unscored, which is inside the band where help neither
  rises nor fades.
- **Real use ends the exclusion.** Once a live event changes an unscored field, the field is real data and leaves
  `unscoredFields`.

  For example, a Talk tap moves communicationAccess. The value then starts from the 0.5 placeholder plus the change.
  This is the one point where the placeholder's value matters, and it is documented here.
- **"Mark it for review later".** The caregiver sees "Not answered yet: …" on the questionnaire summary card
  (Configuration), next to the existing "Correct or retake answers" link.
  - The note is worked out from the saved assessment. A domain counts as not answered when its score is missing or
    0, which is how `domainScoresFromAnswers` stores a domain with no answers. Nothing new is stored.
  - Today on main every submission must answer all 72 questions, so the note appears only for older rows.
  - With #318, which allows partial answers, it is the caregiver's reminder. #318 already turns a 0 into "not scored"
    before the engine (`scoredDomainScores`), so a skipped domain reaches this code as missing and is marked
    unscored here. The baseline schema keeps refusing 0 (AV-01 INVALID_BASELINES).
  - With no saved questionnaire at all, every assessed field is unscored and the card already says "No setup
    questionnaire has been saved yet".

### 3.3 Reconcile (`reconcileAdaptiveStateWithBaseline`)
- **Talk gains are tracked.** A new optional field `aacCommunicationGain`, from 0 to 1, adds up the communicationAccess
  each `COMMUNICATION_SUCCEEDED` actually added (the change after clamping).
- **communicationAccess** becomes `clamp(new baseline value + aacCommunicationGain)`. Talk progress is kept; Playtime
  changes (`PROMPT_COMPLETED`) are not. It is unscored only if the new baseline has no communication score **and**
  there are no Talk gains.
- **regulationStability and interactionTolerance:**
  - a live (scored) value is kept, as before;
  - a field that is still a placeholder takes the new baseline value, and is unscored only if the baseline has no
    score either.
- **executiveFunctionSupportNeed:** the new baseline value, as before. It is unscored if the baseline has no score.
- **The rest is unchanged:** sessionDemand, sensory (max), transitionReadiness (average), pace and supports.

### 3.4 Overload (`reduceAdaptiveState`, `SENSORY_OVERLOAD_DETECTED`)
- The channel becomes `max(current, reading)`. A reading never lowers load. Load still comes down through the existing
  settles: a new session −0.3, a finished calm break −0.3, and each Talk success −0.05.
- The regulation, tolerance and demand changes scale with the reading, as before.

## 4. Governance
- **No walled file changes.** Everything is in `shared/adaptive/` plus one results-screen note.
  `server/adaptiveEngine.ts` is untouched: it already calls reconcile with the migrated state.
- **Stored data stays valid.** The two new fields are optional, so stored states and snapshots still parse, and the
  schema version stays 2.
- **No clinical claim.** This fixes the direction and the data handling the owner chose. It does not set clinical
  thresholds. Policy thresholds are AV-02's subject and are not changed.
- **Unrounded values.** Comparisons use a tolerance of 1e-9.

## 5. Responsibilities
| Unit | Responsibility |
|---|---|
| `shared/adaptive/model.ts` | Schema (two optional fields); baseline direction and placeholders; reconcile rules; metrics that leave out unscored terms |
| `shared/adaptive/reducer.ts` | Overload `max`; `aacCommunicationGain`; removing a field from `unscoredFields` once an event changes it |
| `shared/adaptive/policies.ts` | Skipping conditions on unscored fields, with trace reason `unscored` |
| `shared/instructional-safety/gate.ts` | The landscape heuristics skip unscored fields, like the policies |
| `shared/adaptive/unansweredDomains.ts` | Lists the assessed domains with no score (missing or 0), for the note |
| `server/adaptiveEngine.golden.test.ts` + golden | The "highSupport" profile gets 1s (it had 3s, written under the old reading); golden regenerated |
| Skill-check results screen | "Not answered yet" note |
| `test/verification/adaptive/*` | AV-01 reference and requirements updated to these rules; matrix regenerated |

## 5a. Found while doing this (not changed here)
- **The "limit choices" rule raises choices for the child who needs the most help.**
  - The rule `support-high-executive-need` (executiveFunctionSupportNeed ≥ 0.8) sets 4 choices.
  - `selectedChoiceLimit` takes `max(rule value, choiceLimitCap)`, because `choiceLimitCap` is a floor
    (`docs/INSTRUCTIONAL_SAFETY_LAYER.md`). A support-level-3 child (floor 2) with a limited adaptive answer
    therefore gets 4 choices, which also lets more actions into Learn and My World.
  - It was already true before ADP-2: the adaptive direction is unchanged. The golden shows it now that its
    high-support profile has consistent answers.
  - This is a policy-rule question for AV-02 (policies), for the owner to decide. Talk is not affected: it always
    shows every tile.
- **The structured Talk layout still can't start from an assessment alone.** Its threshold is communicationAccess
  < 0.2, and the lowest baseline is now 1/3 (answer 1). Thresholds are AV-02's subject.

## 6. Tests (written first)
- **Direction:** every mapped domain at 1, 2 and 3 gives the values in the table (reference plus explicit values).
- **Unanswered:**
  - the field is 0.5 and listed as unscored;
  - a policy that would fire on 0.5 does not fire on an unscored field, and the trace says `unscored`;
  - metrics leave it out;
  - a live event removes the field from `unscoredFields`.
- **Reconcile:**
  - Talk gains survive and Playtime changes do not;
  - each unscored or scored combination for every field;
  - reproducible, with the inputs unchanged.
- **Overload:** a lower reading leaves the channel unchanged, and a higher reading raises it.
- **Results screen:** an assessment missing two domains shows them under "Not answered yet".
- **Mutation checks** on each new rule.
