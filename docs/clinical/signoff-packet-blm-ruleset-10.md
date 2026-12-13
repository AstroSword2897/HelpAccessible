# BLM sign-off packet: blm-ruleset-10

Generated 2026-12-13 by `scripts/blm-signoff-packet.ts`. 19 live pattern→intervention pairs.

Each pair is switched on for families only after a BCBA signs it here and the owner records it in
`release/blm-signoffs.json` (plan 2.1, A-12). A sign-off counts for this rule-set version only, at strength
Strong or Moderate. Unsigned pairs are refused in production; nothing else changes what AuXel suggests.

AuXel's rules suggest what to try from what a caregiver logged. They do not diagnose, and they do not claim a
behaviour's cause.
## Ordering status: PROVISIONAL

10 of 10 toolkit priorities are unconfirmed. The ordering is a PROVISIONAL implementation default, not clinically validated and not clinician-endorsed; it was seeded from the legacy rule priorities as a controlled migration (docs/behavior/TOOLKIT_PRIORITY.md). Signing a pair below does not approve its priority.

These values are in use now. Approving a priority records clinical endorsement; it does not switch the value on or change the order.

Measured changes from blm-ruleset-9: docs/behavior/TOOLKIT_PRIORITY.md §7. The one change in what is selected: HIGH_PROMPT_DEPENDENCY without SEVERITY_RISING now selects REDUCE_TABLET_COMPLEXITY and suppresses START_SHORT_LEARN_LESSON (the contraindication itself is unchanged).

| Intervention | Toolkit priority | Status |
|---|---|---|
| REDUCE_TABLET_COMPLEXITY | 40 | Unconfirmed |
| ENABLE_REGULATION_MODE | 50 | Unconfirmed |
| PRE_TRANSITION_VISUAL_SCHEDULE | 50 | Unconfirmed |
| PREPARE_QUIET_SPACE | 55 | Unconfirmed |
| PAIR_ESCAPE_LOOP_WITH_REQUESTING | 70 | Unconfirmed |
| LOG_ABC_WITH_CONTEXT_TAGS | 80 | Unconfirmed |
| START_SHORT_LEARN_LESSON | 85 | Unconfirmed |
| REVIEW_SENSORY_ENVIRONMENT | 90 | Unconfirmed |
| PRACTICE_COMMUNICATION_PHRASES | 110 | Unconfirmed |
| CELEBRATE_STEADY_COMMUNICATION | 200 | Unconfirmed |

## 1. A_B_HIGH_CORRELATION → PRE_TRANSITION_VISUAL_SCHEDULE

Rule id `A_B_HIGH_CORRELATION→PRE_TRANSITION_VISUAL_SCHEDULE`

**When it is suggested**
- Pattern: Same before-and-behavior entry logged repeatedly (trigger)
- Toolkit priority 50 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: A_B_HIGH_CORRELATION 100, A_B_HIGH_CORRELATION_ESCALATING 50)
- Not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Show what's coming before a change": Before a change you know is coming, show a picture schedule, a first-then card, or a countdown.
- Goal: Before a change you know is coming, show a picture schedule or a first-then card, so your child knows what happens next and has less reason to try to avoid it.

**Evidence map claim**
- Strength Strong; source Geiger et al. (2010) — function-based treatments for escape-maintained behavior; FCT meta-analyses (`geiger2010_fct_escape`)
- Known risks: Possible extinction burst if FCT not paired with reinforcement; co-occurrence ≠ confirmed escape function
- Safety gate: strategy `visual_schedule`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "A_B_HIGH_CORRELATION",
  "interventionId": "PRE_TRANSITION_VISUAL_SCHEDULE",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 2. A_B_HIGH_CORRELATION → PAIR_ESCAPE_LOOP_WITH_REQUESTING

Rule id `A_B_HIGH_CORRELATION→PAIR_ESCAPE_LOOP_WITH_REQUESTING`

**When it is suggested**
- Pattern: Same before-and-behavior entry logged repeatedly (trigger)
- Toolkit priority 70 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: A_B_HIGH_CORRELATION 120, A_B_HIGH_CORRELATION_ESCALATING 70)
- Not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Practice asking for a break before hard moments": Just before the moment that usually turns hard, help your child tap a phrase to ask for a break.
- Goal: Just before the moment that usually turns hard, prompt your child to use the tablet to ask for a break.

**Evidence map claim**
- Strength Strong; source Geiger et al. (2010) — function-based treatments for escape-maintained behavior; FCT meta-analyses (`geiger2010_fct_escape`)
- Known risks: Possible extinction burst if FCT not paired with reinforcement; co-occurrence ≠ confirmed escape function
- Safety gate: strategy `choice_making`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "A_B_HIGH_CORRELATION",
  "interventionId": "PAIR_ESCAPE_LOOP_WITH_REQUESTING",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 3. A_B_HIGH_CORRELATION_ESCALATING → PRE_TRANSITION_VISUAL_SCHEDULE

Rule id `A_B_HIGH_CORRELATION_ESCALATING→PRE_TRANSITION_VISUAL_SCHEDULE`

**When it is suggested**
- Pattern: Same before-and-behavior entry logged repeatedly, often rated high (trigger)
- Toolkit priority 50 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: A_B_HIGH_CORRELATION 100, A_B_HIGH_CORRELATION_ESCALATING 50)
- Not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Show what's coming before a change": Before a change you know is coming, show a picture schedule, a first-then card, or a countdown.
- Goal: Before a change you know is coming, show a picture schedule or a first-then card, so your child knows what happens next and has less reason to try to avoid it.

**Evidence map claim**
- Strength Strong; source Same as A_B_HIGH_CORRELATION; escalating severity warrants proactive regulation (`geiger2010_fct_escape`)
- Known risks: Same as above; prioritize safety when high-severity fraction rises
- Safety gate: strategy `visual_schedule`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "A_B_HIGH_CORRELATION_ESCALATING",
  "interventionId": "PRE_TRANSITION_VISUAL_SCHEDULE",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 4. A_B_HIGH_CORRELATION_ESCALATING → PREPARE_QUIET_SPACE

Rule id `A_B_HIGH_CORRELATION_ESCALATING→PREPARE_QUIET_SPACE`

**When it is suggested**
- Pattern: Same before-and-behavior entry logged repeatedly, often rated high (trigger)
- Toolkit priority 55 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: A_B_HIGH_CORRELATION_ESCALATING 60, LOW_RECOVERY_RATE 55)
- Not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Set up a quiet spot": Pick a calm, low-noise place your child can go to after a hard moment.
- Goal: Set up a quiet, low-noise spot your child can always get to after a hard moment.

**Evidence map claim**
- Strength Strong; source Same as A_B_HIGH_CORRELATION; escalating severity warrants proactive regulation (`geiger2010_fct_escape`)
- Known risks: Same as above; prioritize safety when high-severity fraction rises
- Safety gate: strategy `break_offer`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "A_B_HIGH_CORRELATION_ESCALATING",
  "interventionId": "PREPARE_QUIET_SPACE",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 5. A_B_HIGH_CORRELATION_ESCALATING → PAIR_ESCAPE_LOOP_WITH_REQUESTING

Rule id `A_B_HIGH_CORRELATION_ESCALATING→PAIR_ESCAPE_LOOP_WITH_REQUESTING`

**When it is suggested**
- Pattern: Same before-and-behavior entry logged repeatedly, often rated high (trigger)
- Toolkit priority 70 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: A_B_HIGH_CORRELATION 120, A_B_HIGH_CORRELATION_ESCALATING 70)
- Not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Practice asking for a break before hard moments": Just before the moment that usually turns hard, help your child tap a phrase to ask for a break.
- Goal: Just before the moment that usually turns hard, prompt your child to use the tablet to ask for a break.

**Evidence map claim**
- Strength Strong; source Same as A_B_HIGH_CORRELATION; escalating severity warrants proactive regulation (`geiger2010_fct_escape`)
- Known risks: Same as above; prioritize safety when high-severity fraction rises
- Safety gate: strategy `choice_making`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "A_B_HIGH_CORRELATION_ESCALATING",
  "interventionId": "PAIR_ESCAPE_LOOP_WITH_REQUESTING",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 6. SEVERITY_RISING → REDUCE_TABLET_COMPLEXITY

Rule id `SEVERITY_RISING→REDUCE_TABLET_COMPLEXITY`

**When it is suggested**
- Pattern: Rising high-severity frequency (severity)
- Toolkit priority 40 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: SEVERITY_RISING 40, HIGH_PROMPT_DEPENDENCY 95)
- Not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: START_SHORT_LEARN_LESSON
- Not suggested while these patterns are active: none

**What the parent is told**
- "Show fewer choices on the tablet for now": In Configuration, lower how many buttons the tablet shows at once while things are harder.
- Goal: While things are harder, show only 2 or 3 choices on the tablet at a time.

**Evidence map claim**
- Strength Moderate; source Demand reduction and antecedent modification (BACB practice guidelines) (`bcba_demand_reduction`)
- Known risks: Reducing complexity may limit learning opportunities if over-applied
- Safety gate: strategy `sensory_reduction`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "SEVERITY_RISING",
  "interventionId": "REDUCE_TABLET_COMPLEXITY",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 7. SEVERITY_RISING → ENABLE_REGULATION_MODE

Rule id `SEVERITY_RISING→ENABLE_REGULATION_MODE`

**When it is suggested**
- Pattern: Rising high-severity frequency (severity)
- Toolkit priority 50 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: SEVERITY_RISING 50, LOW_RECOVERY_RATE 65, REGULATION_REQUESTS_FREQUENT 130)
- Not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Offer the calm break on the tablet": When you see the first signs of a hard moment, open the calm break before it builds.
- Goal: Offer the calm break on the tablet before things get hard, so your child learns it is always there.

**Evidence map claim**
- Strength Moderate; source Demand reduction and antecedent modification (BACB practice guidelines) (`bcba_demand_reduction`)
- Known risks: Reducing complexity may limit learning opportunities if over-applied
- Safety gate: strategy `break_offer`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "SEVERITY_RISING",
  "interventionId": "ENABLE_REGULATION_MODE",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 8. SEVERITY_RISING → LOG_ABC_WITH_CONTEXT_TAGS

Rule id `SEVERITY_RISING→LOG_ABC_WITH_CONTEXT_TAGS`

**When it is suggested**
- Pattern: Rising high-severity frequency (severity)
- Toolkit priority 80 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: SEVERITY_RISING 80, HIGH_CONTEXT_TAG_LOAD 100)
- Not suggested again until 6 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Log the next hard moment, with tags": After the next hard moment, write what happened before, what your child did, what happened after, and add tags.
- Goal: Within 30 minutes of a hard moment, log what happened before, what your child did, what happened after, and add tags.

**Evidence map claim**
- Strength Moderate; source Demand reduction and antecedent modification (BACB practice guidelines) (`bcba_demand_reduction`)
- Known risks: Reducing complexity may limit learning opportunities if over-applied
- Safety gate: no strategy mapped (the gate refuses it as unmapped)

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "SEVERITY_RISING",
  "interventionId": "LOG_ABC_WITH_CONTEXT_TAGS",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 9. SEVERITY_EASING → CELEBRATE_STEADY_COMMUNICATION

Rule id `SEVERITY_EASING→CELEBRATE_STEADY_COMMUNICATION`

**When it is suggested**
- Pattern: Easing high-severity frequency (severity)
- Toolkit priority 200 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: SEVERITY_EASING 200, ENGAGEMENT_STEADY 220)
- Not suggested again until 48 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Praise Talk use": When your child uses Talk, respond right away and praise it. Keep their phrases easy to find.
- Goal: When your child uses a Talk button, respond right away with praise, a favorite item, or an activity they like.

**Evidence map claim**
- Strength Moderate; source Differential reinforcement of alternative behavior (DRA) (`reinforcement_differential`)
- Known risks: Ensure reinforcement is contingent on observed communication
- Safety gate: strategy `mastered_content_review`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "SEVERITY_EASING",
  "interventionId": "CELEBRATE_STEADY_COMMUNICATION",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 10. HIGH_CONTEXT_TAG_LOAD → REVIEW_SENSORY_ENVIRONMENT

Rule id `HIGH_CONTEXT_TAG_LOAD→REVIEW_SENSORY_ENVIRONMENT`

**When it is suggested**
- Pattern: Context tag linked to intensity (trigger)
- Toolkit priority 90 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: HIGH_CONTEXT_TAG_LOAD 90, REGULATION_REQUESTS_FREQUENT 140)
- Not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Check noise, light, and what's being asked": In the places your tags point to, check the noise, the light, and how much is being asked of your child.
- Goal: In the places where hard moments happen, check the noise, the light, and how much is being asked of your child, and lower what you can.

**Evidence map claim**
- Strength Emerging; source Sensory integration / environmental modification literature (`sensory_assessment`)
- Known risks: Environmental changes alone may not address function
- Safety gate: strategy `sensory_reduction`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "HIGH_CONTEXT_TAG_LOAD",
  "interventionId": "REVIEW_SENSORY_ENVIRONMENT",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 11. HIGH_CONTEXT_TAG_LOAD → LOG_ABC_WITH_CONTEXT_TAGS

Rule id `HIGH_CONTEXT_TAG_LOAD→LOG_ABC_WITH_CONTEXT_TAGS`

**When it is suggested**
- Pattern: Context tag linked to intensity (trigger)
- Toolkit priority 80 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: SEVERITY_RISING 80, HIGH_CONTEXT_TAG_LOAD 100)
- Not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Log the next hard moment, with tags": After the next hard moment, write what happened before, what your child did, what happened after, and add tags.
- Goal: Within 30 minutes of a hard moment, log what happened before, what your child did, what happened after, and add tags.

**Evidence map claim**
- Strength Emerging; source Sensory integration / environmental modification literature (`sensory_assessment`)
- Known risks: Environmental changes alone may not address function
- Safety gate: no strategy mapped (the gate refuses it as unmapped)

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "HIGH_CONTEXT_TAG_LOAD",
  "interventionId": "LOG_ABC_WITH_CONTEXT_TAGS",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 12. LOW_RECOVERY_RATE → PREPARE_QUIET_SPACE

Rule id `LOW_RECOVERY_RATE→PREPARE_QUIET_SPACE`

**When it is suggested**
- Pattern: Talk use after logged hard moments (regulation)
- Toolkit priority 55 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: A_B_HIGH_CORRELATION_ESCALATING 60, LOW_RECOVERY_RATE 55)
- Not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Set up a quiet spot": Pick a calm, low-noise place your child can go to after a hard moment.
- Goal: Set up a quiet, low-noise spot your child can always get to after a hard moment.

**Evidence map claim**
- Strength Moderate; source Post-incident regulation and communication re-engagement (`recovery_regulation`)
- Known risks: Recovery proxy (tablet tap) ≠ functional recovery; clinical judgment required
- Safety gate: strategy `break_offer`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "LOW_RECOVERY_RATE",
  "interventionId": "PREPARE_QUIET_SPACE",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 13. LOW_RECOVERY_RATE → ENABLE_REGULATION_MODE

Rule id `LOW_RECOVERY_RATE→ENABLE_REGULATION_MODE`

**When it is suggested**
- Pattern: Talk use after logged hard moments (regulation)
- Toolkit priority 50 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: SEVERITY_RISING 50, LOW_RECOVERY_RATE 65, REGULATION_REQUESTS_FREQUENT 130)
- Not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Offer the calm break on the tablet": When you see the first signs of a hard moment, open the calm break before it builds.
- Goal: Offer the calm break on the tablet before things get hard, so your child learns it is always there.

**Evidence map claim**
- Strength Moderate; source Post-incident regulation and communication re-engagement (`recovery_regulation`)
- Known risks: Recovery proxy (tablet tap) ≠ functional recovery; clinical judgment required
- Safety gate: strategy `break_offer`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "LOW_RECOVERY_RATE",
  "interventionId": "ENABLE_REGULATION_MODE",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 14. LOW_RECOVERY_RATE → PRACTICE_COMMUNICATION_PHRASES

Rule id `LOW_RECOVERY_RATE→PRACTICE_COMMUNICATION_PHRASES`

**When it is suggested**
- Pattern: Talk use after logged hard moments (regulation)
- Toolkit priority 110 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: LOW_RECOVERY_RATE 110)
- Not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Practice Talk phrases on the tablet": At a calm moment, open the tablet and use 2 or 3 Talk buttons together with your child.
- Goal: Each day, at a calm moment, practice 2 or 3 Talk phrases with your child, so they can use them when they need them.

**Evidence map claim**
- Strength Moderate; source Post-incident regulation and communication re-engagement (`recovery_regulation`)
- Known risks: Recovery proxy (tablet tap) ≠ functional recovery; clinical judgment required
- Safety gate: strategy `visual_prompt`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "LOW_RECOVERY_RATE",
  "interventionId": "PRACTICE_COMMUNICATION_PHRASES",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 15. HIGH_PROMPT_DEPENDENCY → START_SHORT_LEARN_LESSON

Rule id `HIGH_PROMPT_DEPENDENCY→START_SHORT_LEARN_LESSON`

**When it is suggested**
- Pattern: Lessons started more than completed (learning)
- Toolkit priority 85 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: HIGH_PROMPT_DEPENDENCY 85)
- Not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: REDUCE_TABLET_COMPLEXITY
- Not suggested while these patterns are active: SEVERITY_RISING

**What the parent is told**
- "Finish one short Learn lesson": Start Learn and finish one short practice round.
- Goal: In each tablet session, finish at least one short Learn lesson from start to end.
- Not shown in V1: it needs Learn & Play, which is off (A-13).

**Evidence map claim**
- Strength Moderate; source Prompt fading and errorless learning (`prompt_fading`)
- Known risks: Blocked when SEVERITY_RISING active
- Safety gate: strategy `task_analysis`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "HIGH_PROMPT_DEPENDENCY",
  "interventionId": "START_SHORT_LEARN_LESSON",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 16. HIGH_PROMPT_DEPENDENCY → REDUCE_TABLET_COMPLEXITY

Rule id `HIGH_PROMPT_DEPENDENCY→REDUCE_TABLET_COMPLEXITY`

**When it is suggested**
- Pattern: Lessons started more than completed (learning)
- Toolkit priority 40 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: SEVERITY_RISING 40, HIGH_PROMPT_DEPENDENCY 95)
- Not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Show fewer choices on the tablet for now": In Configuration, lower how many buttons the tablet shows at once while things are harder.
- Goal: While things are harder, show only 2 or 3 choices on the tablet at a time.

**Evidence map claim**
- Strength Moderate; source Prompt fading and errorless learning (`prompt_fading`)
- Known risks: Blocked when SEVERITY_RISING active
- Safety gate: strategy `sensory_reduction`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "HIGH_PROMPT_DEPENDENCY",
  "interventionId": "REDUCE_TABLET_COMPLEXITY",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 17. ENGAGEMENT_STEADY → CELEBRATE_STEADY_COMMUNICATION

Rule id `ENGAGEMENT_STEADY→CELEBRATE_STEADY_COMMUNICATION`

**When it is suggested**
- Pattern: Steady Talk use on the tablet (engagement)
- Toolkit priority 200 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: SEVERITY_EASING 200, ENGAGEMENT_STEADY 220)
- Not suggested again until 48 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Praise Talk use": When your child uses Talk, respond right away and praise it. Keep their phrases easy to find.
- Goal: When your child uses a Talk button, respond right away with praise, a favorite item, or an activity they like.

**Evidence map claim**
- Strength Moderate; source Differential reinforcement (`reinforcement_differential`)
- Known risks: —
- Safety gate: strategy `mastered_content_review`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "ENGAGEMENT_STEADY",
  "interventionId": "CELEBRATE_STEADY_COMMUNICATION",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 18. REGULATION_REQUESTS_FREQUENT → ENABLE_REGULATION_MODE

Rule id `REGULATION_REQUESTS_FREQUENT→ENABLE_REGULATION_MODE`

**When it is suggested**
- Pattern: Calm break opened often (regulation)
- Toolkit priority 50 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: SEVERITY_RISING 50, LOW_RECOVERY_RATE 65, REGULATION_REQUESTS_FREQUENT 130)
- Not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Offer the calm break on the tablet": When you see the first signs of a hard moment, open the calm break before it builds.
- Goal: Offer the calm break on the tablet before things get hard, so your child learns it is always there.

**Evidence map claim**
- Strength Moderate; source Self-regulation and co-regulation strategies (`self_regulation`)
- Known risks: Frequent regulation requests may indicate under-supported environment
- Safety gate: strategy `break_offer`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "REGULATION_REQUESTS_FREQUENT",
  "interventionId": "ENABLE_REGULATION_MODE",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```

## 19. REGULATION_REQUESTS_FREQUENT → REVIEW_SENSORY_ENVIRONMENT

Rule id `REGULATION_REQUESTS_FREQUENT→REVIEW_SENSORY_ENVIRONMENT`

**When it is suggested**
- Pattern: Calm break opened often (regulation)
- Toolkit priority 90 (one value per intervention, lower runs first; urgency, confidence and outcome feedback only break ties)
- Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed (seeded from the lowest blm-ruleset-9 rule priority: HIGH_CONTEXT_TAG_LOAD 90, REGULATION_REQUESTS_FREQUENT 140)
- Not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Check noise, light, and what's being asked": In the places your tags point to, check the noise, the light, and how much is being asked of your child.
- Goal: In the places where hard moments happen, check the noise, the light, and how much is being asked of your child, and lower what you can.

**Evidence map claim**
- Strength Moderate; source Self-regulation and co-regulation strategies (`self_regulation`)
- Known risks: Frequent regulation requests may indicate under-supported environment
- Safety gate: strategy `sensory_reduction`, evidence tier emerging, registry state approved, human review required

**History:** Never signed.

**Sign-off** (to be completed by the reviewing BCBA)
- [ ] Approve at Strong   - [ ] Approve at Moderate   - [ ] Do not approve
- Name and credential: ______________________   Date: __________
- Comments:

Record entry, for the owner to add to `release/blm-signoffs.json` once signed:
```json
{
  "patternId": "REGULATION_REQUESTS_FREQUENT",
  "interventionId": "REVIEW_SENSORY_ENVIRONMENT",
  "strength": "Strong | Moderate",
  "signedBy": "",
  "signedOn": "YYYY-MM-DD",
  "rulesetVersion": "blm-ruleset-10"
}
```
