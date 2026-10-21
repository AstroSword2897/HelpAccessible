# BLM sign-off packet: blm-ruleset-2

Generated 2026-10-18 by `scripts/blm-signoff-packet.ts`. 19 live pattern→intervention pairs.

Each pair is switched on for families only after a BCBA signs it here and the owner records it in
`release/blm-signoffs.json` (plan 2.1, A-12). A sign-off counts for this rule-set version only, at strength
Strong or Moderate. Unsigned pairs are refused in production; nothing else changes what AuXel suggests.

AuXel's rules suggest what to try from what a caregiver logged. They do not diagnose, and they do not claim a
behaviour's cause.
## 1. A_B_HIGH_CORRELATION → PRE_TRANSITION_VISUAL_SCHEDULE

Rule id `A_B_HIGH_CORRELATION→PRE_TRANSITION_VISUAL_SCHEDULE`

**When it is suggested**
- Pattern: Recurring antecedent → behavior correlation (trigger)
- Priority 100 (lower runs first); not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Use a transition visual before changes": Show a simple first-then or countdown before the known trigger.
- Goal: Use a visual schedule or first-then board before known transitions to reduce antecedent-driven escape behavior.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 2. A_B_HIGH_CORRELATION → PAIR_ESCAPE_LOOP_WITH_REQUESTING

Rule id `A_B_HIGH_CORRELATION→PAIR_ESCAPE_LOOP_WITH_REQUESTING`

**When it is suggested**
- Pattern: Recurring antecedent → behavior correlation (trigger)
- Priority 120 (lower runs first); not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Pair the trigger moment with a request phrase": Before the known trigger, prompt one tablet request phrase.
- Goal: Prompt the child to use the tablet to request a break before the identified escape trigger occurs.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 3. A_B_HIGH_CORRELATION_ESCALATING → PRE_TRANSITION_VISUAL_SCHEDULE

Rule id `A_B_HIGH_CORRELATION_ESCALATING→PRE_TRANSITION_VISUAL_SCHEDULE`

**When it is suggested**
- Pattern: Escalating antecedent → behavior correlation (trigger)
- Priority 50 (lower runs first); not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Use a transition visual before changes": Show a simple first-then or countdown before the known trigger.
- Goal: Use a visual schedule or first-then board before known transitions to reduce antecedent-driven escape behavior.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 4. A_B_HIGH_CORRELATION_ESCALATING → PREPARE_QUIET_SPACE

Rule id `A_B_HIGH_CORRELATION_ESCALATING→PREPARE_QUIET_SPACE`

**When it is suggested**
- Pattern: Escalating antecedent → behavior correlation (trigger)
- Priority 60 (lower runs first); not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Prepare a quiet recovery space": Identify a low-sensory spot to use after high-intensity moments.
- Goal: Identify and prepare a low-sensory recovery space the child can reliably access after high-severity episodes.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 5. A_B_HIGH_CORRELATION_ESCALATING → PAIR_ESCAPE_LOOP_WITH_REQUESTING

Rule id `A_B_HIGH_CORRELATION_ESCALATING→PAIR_ESCAPE_LOOP_WITH_REQUESTING`

**When it is suggested**
- Pattern: Escalating antecedent → behavior correlation (trigger)
- Priority 70 (lower runs first); not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Pair the trigger moment with a request phrase": Before the known trigger, prompt one tablet request phrase.
- Goal: Prompt the child to use the tablet to request a break before the identified escape trigger occurs.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 6. SEVERITY_RISING → REDUCE_TABLET_COMPLEXITY

Rule id `SEVERITY_RISING→REDUCE_TABLET_COMPLEXITY`

**When it is suggested**
- Pattern: Rising high-severity frequency (severity)
- Priority 40 (lower runs first); not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: START_SHORT_LEARN_LESSON
- Not suggested while these patterns are active: none

**What the parent is told**
- "Reduce tablet complexity for now": Lower simultaneous choices in Configuration to match current regulation.
- Goal: Reduce simultaneous tablet choices to 2–3 options during elevated behavior periods.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 7. SEVERITY_RISING → ENABLE_REGULATION_MODE

Rule id `SEVERITY_RISING→ENABLE_REGULATION_MODE`

**When it is suggested**
- Pattern: Rising high-severity frequency (severity)
- Priority 50 (lower runs first); not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Offer regulation mode on the tablet": Use regulation/calm mode when early signs appear, before escalation.
- Goal: Offer regulation mode before escalation occurs; establish it as a predictable, calm pathway.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 8. SEVERITY_RISING → LOG_ABC_WITH_CONTEXT_TAGS

Rule id `SEVERITY_RISING→LOG_ABC_WITH_CONTEXT_TAGS`

**When it is suggested**
- Pattern: Rising high-severity frequency (severity)
- Priority 80 (lower runs first); not suggested again until 6 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Log ABC with context tags": Capture antecedent, behavior, consequence, and tags after the next episode.
- Goal: Log each behavioral episode with antecedent, behavior, consequence, and context tags within 30 minutes of occurrence.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 9. SEVERITY_EASING → CELEBRATE_STEADY_COMMUNICATION

Rule id `SEVERITY_EASING→CELEBRATE_STEADY_COMMUNICATION`

**When it is suggested**
- Pattern: Easing high-severity frequency (severity)
- Priority 200 (lower runs first); not suggested again until 48 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Reinforce steady communication": Acknowledge successful Talk use; keep phrases visible and rewarding.
- Goal: Acknowledge and reinforce successful Talk button use with a preferred item, activity, or verbal praise.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 10. HIGH_CONTEXT_TAG_LOAD → REVIEW_SENSORY_ENVIRONMENT

Rule id `HIGH_CONTEXT_TAG_LOAD→REVIEW_SENSORY_ENVIRONMENT`

**When it is suggested**
- Pattern: Context tag linked to intensity (trigger)
- Priority 90 (lower runs first); not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Review sensory environment": Check sound, lighting, and demand level around tagged triggers.
- Goal: Conduct a structured review of sound, light, and demand levels in contexts associated with identified triggers.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 11. HIGH_CONTEXT_TAG_LOAD → LOG_ABC_WITH_CONTEXT_TAGS

Rule id `HIGH_CONTEXT_TAG_LOAD→LOG_ABC_WITH_CONTEXT_TAGS`

**When it is suggested**
- Pattern: Context tag linked to intensity (trigger)
- Priority 100 (lower runs first); not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Log ABC with context tags": Capture antecedent, behavior, consequence, and tags after the next episode.
- Goal: Log each behavioral episode with antecedent, behavior, consequence, and context tags within 30 minutes of occurrence.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 12. LOW_RECOVERY_RATE → PREPARE_QUIET_SPACE

Rule id `LOW_RECOVERY_RATE→PREPARE_QUIET_SPACE`

**When it is suggested**
- Pattern: Slow return to communication after intensity (regulation)
- Priority 55 (lower runs first); not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Prepare a quiet recovery space": Identify a low-sensory spot to use after high-intensity moments.
- Goal: Identify and prepare a low-sensory recovery space the child can reliably access after high-severity episodes.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 13. LOW_RECOVERY_RATE → ENABLE_REGULATION_MODE

Rule id `LOW_RECOVERY_RATE→ENABLE_REGULATION_MODE`

**When it is suggested**
- Pattern: Slow return to communication after intensity (regulation)
- Priority 65 (lower runs first); not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Offer regulation mode on the tablet": Use regulation/calm mode when early signs appear, before escalation.
- Goal: Offer regulation mode before escalation occurs; establish it as a predictable, calm pathway.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 14. LOW_RECOVERY_RATE → PRACTICE_COMMUNICATION_PHRASES

Rule id `LOW_RECOVERY_RATE→PRACTICE_COMMUNICATION_PHRASES`

**When it is suggested**
- Pattern: Slow return to communication after intensity (regulation)
- Priority 110 (lower runs first); not suggested again until 12 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Practice Talk phrases on the tablet": Open the child tablet and use 2–3 Talk buttons during calm moments.
- Goal: Practice 2–3 Talk button phrases during calm, low-demand moments each day to build functional communication.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 15. HIGH_PROMPT_DEPENDENCY → START_SHORT_LEARN_LESSON

Rule id `HIGH_PROMPT_DEPENDENCY→START_SHORT_LEARN_LESSON`

**When it is suggested**
- Pattern: Lessons started more than completed (learning)
- Priority 85 (lower runs first); not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: REDUCE_TABLET_COMPLEXITY
- Not suggested while these patterns are active: SEVERITY_RISING

**What the parent is told**
- "Complete one short Learn cycle": Start Learn and finish one short practice round.
- Goal: Complete at least one full Learn cycle per session to build prompt-completion momentum.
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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 16. HIGH_PROMPT_DEPENDENCY → REDUCE_TABLET_COMPLEXITY

Rule id `HIGH_PROMPT_DEPENDENCY→REDUCE_TABLET_COMPLEXITY`

**When it is suggested**
- Pattern: Lessons started more than completed (learning)
- Priority 95 (lower runs first); not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Reduce tablet complexity for now": Lower simultaneous choices in Configuration to match current regulation.
- Goal: Reduce simultaneous tablet choices to 2–3 options during elevated behavior periods.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 17. ENGAGEMENT_STEADY → CELEBRATE_STEADY_COMMUNICATION

Rule id `ENGAGEMENT_STEADY→CELEBRATE_STEADY_COMMUNICATION`

**When it is suggested**
- Pattern: Steady tablet communication (engagement)
- Priority 220 (lower runs first); not suggested again until 48 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Reinforce steady communication": Acknowledge successful Talk use; keep phrases visible and rewarding.
- Goal: Acknowledge and reinforce successful Talk button use with a preferred item, activity, or verbal praise.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 18. REGULATION_REQUESTS_FREQUENT → ENABLE_REGULATION_MODE

Rule id `REGULATION_REQUESTS_FREQUENT→ENABLE_REGULATION_MODE`

**When it is suggested**
- Pattern: Frequent regulation mode use (regulation)
- Priority 130 (lower runs first); not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Offer regulation mode on the tablet": Use regulation/calm mode when early signs appear, before escalation.
- Goal: Offer regulation mode before escalation occurs; establish it as a predictable, calm pathway.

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
  "rulesetVersion": "blm-ruleset-2"
}
```

## 19. REGULATION_REQUESTS_FREQUENT → REVIEW_SENSORY_ENVIRONMENT

Rule id `REGULATION_REQUESTS_FREQUENT→REVIEW_SENSORY_ENVIRONMENT`

**When it is suggested**
- Pattern: Frequent regulation mode use (regulation)
- Priority 140 (lower runs first); not suggested again until 24 h after the caregiver last marked it done
- Not suggested together with: none
- Not suggested while these patterns are active: none

**What the parent is told**
- "Review sensory environment": Check sound, lighting, and demand level around tagged triggers.
- Goal: Conduct a structured review of sound, light, and demand levels in contexts associated with identified triggers.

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
  "rulesetVersion": "blm-ruleset-2"
}
```
