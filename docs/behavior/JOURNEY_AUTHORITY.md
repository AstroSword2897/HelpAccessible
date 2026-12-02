# Learner Journey recommendation authority (Package 3): intended behaviour

This is Package 3 of the caregiver feedback consolidation (ADR-019). It closes REMAINING_WORK_PLAN P0-7, by owner decision (2026-11-22).

## Problem (verified on `main` @ `5055951`)
`GET /api/behavior/journey` (`registerBehaviorRoutes.ts` → `assessLearnerJourney`) returns caregiver-facing guidance that never passes the BLM's sign-off gate or its profile-completeness gate:
- **`feedback.behaviorFeedback`:** behaviour-function hypotheses (`escape`/`attention`/`tangible`/`automatic`) inferred from app activity (`journey/functionHypothesis.ts`), with replacement targets and reinforcer suggestions;
- **`feedback.nextStepRecommendations`, and each skill's `nextStep`:** actionable ABA strategies (prompt fading, DRA/DRI/DRO, generalisation probes, preference assessment);
- **`feedback.windowSummary`:** "Most important this period: …", quoting the top BLM inference. That includes R5, "Possible reinforcer satiation or motivating operation shift", shown on Overview;
- **`analysis.inferences`:** the raw inference list.

This makes two systems that tell caregivers what to do, under different governance.

## Intended behaviour
- **The journey reports skill progress, milestones and learning history only.** The BLM, behind the safety gate, is the only source of behavioural support recommendations (ADR-019 §1).
- **One boundary:** the caregiver view, `caregiverJourneyView` in `shared/behavior/journey/caregiverView.ts`, applied in the journey route. It returns:

| Field | Caregiver view |
|---|---|
| `feedback.skillFeedback[]` | kept: phase, progress summary, prompting note, blocking gates. **`nextStep` set to `null`** |
| `feedback.journeyMilestones`, `feedback.journeyStats` | kept |
| `feedback.behaviorFeedback` | **empty** |
| `feedback.nextStepRecommendations` | **empty** |
| `feedback.windowSummary` | **no "Most important this period" inference line.** The profile prompt, the Talk average and skill accuracy stay |
| `analysis.inferences` | **empty** |
| `skillStateMap`, `gates`, `learnerProfile`, other analysis fields | unchanged |

- **Nothing is deleted.** The calculations stay in code (`journey/feedback.ts`, `functionHypothesis.ts`, the inference engine), so a later, governed route through sign-off can use them.
- **Overview needs no change here.** Its "next steps" render nothing once the list is empty. Package 4 consolidates the advice surfaces.

## Governance
- **No BLM-walled files**, so no rule-set bump. The journey modules and route are outside the wall.
- **The same view serves caregivers and linked therapists** (the route's `assertChildAccess` read).
- **Merge:** not without the owner's approval.

## Responsibilities

| Module | Responsibility |
|---|---|
| `shared/behavior/journey/caregiverView.ts` | The only boundary deciding what of the journey reaches people |
| `shared/behavior/journey/feedback.ts` | Skill and journey calculations; the window summary no longer quotes an inference |
| `server/routes/registerBehaviorRoutes.ts` (journey route) | Return the caregiver view |
