# Instructional safety pilot

Consented cohort for auto-landscape/progression **through** `evaluate`, not around it.

## Consent vs disclosure

F.3 caregiver disclosure stays for **all** caregivers. Pilot adds:

- Parental/caregiver consent
- School FERPA notice (blocked until legal review is dated in `INSTRUCTIONAL_SAFETY_DATA.md`)
- Separate checkbox for any future secondary ML use (default off)

No hidden A/B tests.

## Opt-in

`child_profiles.instructional_pilot_opt_in` defaults false. Auto-landscape candidates are eligible only if opt-in **and** `INSTRUCTIONAL_AUTO_LANDSCAPE`/`INSTRUCTIONAL_AUTO_PROGRESSION` are on **and** both halt flags are off **and** the registry row is approved.

## Halt immediately if

- `break_requested` / `stop_requested` followed by `PROMPT_COMPLETED correct: false` on the same item
- Talk missing from `visibleModes`
- `maxSimultaneousChoices < choiceLimitCap`
- Review-queue `declined` rate above 25% in a 7-day window
- Unexpected spike in `instructional.safety_critical_applied`

## Pre-registered outcomes

Independent accuracy; prompt rate and fade; break/stop counts; generalization probes; caregiver confidence Likert; adverse adaptations; session end without coerced `prompt_completed`.

## Retain / revise table (end of cohort)

| strategyId | retain \| revise \| restrict \| retire | clinicalReviewer | productReviewer | date |
|---|---|---|---|---|
| _empty until signed_ | | | | |

Until this table exists: no `mlplatform` jobs and no training on `instructional_decisions` or `adaptive_events`.
