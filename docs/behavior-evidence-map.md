# Behavior Evidence Map

Living document — **update in the same PR** as any pattern, matcher, or intervention rule change.

**Policy:** Strength must be at least **Moderate** for production use. Every row requires BCBA sign-off before Phase B migration cutover.

**Authority (C-2, 2026-10-16):** this file is the approval record for BLM recommendations. The safety-gate
registry may not mark a strategy `approved` while a live row using it is unsigned; `npm run check:blm-evidence`
(release gate BLM-1) fails until every live row is signed with a review date and is at least Moderate.

**Source evidence (owner decision, C-2):** what published sources say about each intervention, Autism
Speaks first, reaches caregivers through the RAG layer (ADR-015, RAG-1 rules E1-E3). It comes from
passages a person has tagged to the intervention, and only once the source's permission is recorded. It is
not hard-coded here, and it never changes which intervention is recommended or its order.

| patternId | interventionIds | citationKey | abaEvidenceCitation | strength | knownRisksContraindications | clinicianSignOff | lastReviewed |
|-----------|-----------------|-------------|----------------------|----------|----------------------------|------------------|--------------|
| SINGLE_EVENT_SITUATIONAL_SUPPORT | PRE_TRANSITION_VISUAL_SCHEDULE, PRACTICE_COMMUNICATION_PHRASES | visual_schedule_transition | Visual activity schedules and functional communication supports; one observation permits situational support only | Moderate | A single event does not establish recurrence, causation, diagnosis, or behavioral function; use only structured transition, demand, or denied tags and require caregiver choice | draft | _Pending_ |
| A_B_HIGH_CORRELATION | PRE_TRANSITION_VISUAL_SCHEDULE, PAIR_ESCAPE_LOOP_WITH_REQUESTING | geiger2010_fct_escape | Geiger et al. (2010) — function-based treatments for escape-maintained behavior; FCT meta-analyses | Strong | Possible extinction burst if FCT not paired with reinforcement; co-occurrence ≠ confirmed escape function | draft | _Pending_ |
| A_B_HIGH_CORRELATION_ESCALATING | PRE_TRANSITION_VISUAL_SCHEDULE, PREPARE_QUIET_SPACE, PAIR_ESCAPE_LOOP_WITH_REQUESTING | geiger2010_fct_escape | Same as A_B_HIGH_CORRELATION; escalating severity warrants proactive regulation | Strong | Same as above; prioritize safety when high-severity fraction rises | draft | _Pending_ |
| SEVERITY_RISING | REDUCE_TABLET_COMPLEXITY, ENABLE_REGULATION_MODE, LOG_ABC_WITH_CONTEXT_TAGS | bcba_demand_reduction | Demand reduction and antecedent modification (BACB practice guidelines) | Moderate | Reducing complexity may limit learning opportunities if over-applied | draft | _Pending_ |
| SEVERITY_EASING | CELEBRATE_STEADY_COMMUNICATION | reinforcement_differential | Differential reinforcement of alternative behavior (DRA) | Moderate | Ensure reinforcement is contingent on observed communication | draft | _Pending_ |
| HIGH_CONTEXT_TAG_LOAD | REVIEW_SENSORY_ENVIRONMENT, LOG_ABC_WITH_CONTEXT_TAGS | sensory_assessment | Sensory integration / environmental modification literature | Emerging | Environmental changes alone may not address function | draft | _Pending_ |
| LOW_RECOVERY_RATE | PREPARE_QUIET_SPACE, ENABLE_REGULATION_MODE, PRACTICE_COMMUNICATION_PHRASES | recovery_regulation | Post-incident regulation and communication re-engagement | Moderate | Recovery proxy (tablet tap) ≠ functional recovery; clinical judgment required | draft | _Pending_ |
| HIGH_PROMPT_DEPENDENCY | START_SHORT_LEARN_LESSON, REDUCE_TABLET_COMPLEXITY | prompt_fading | Prompt fading and errorless learning | Moderate | Blocked when SEVERITY_RISING active | draft | _Pending_ |
| ENGAGEMENT_GAP | _(none)_ | data_quality_mismatch | Not an engagement practice; tablet and ABC logs do not overlap | Emerging | Do not recommend communication drills from missing overlap | draft | _Pending_ |
| INTERACTION_DATA_GAP | _(none)_ | data_quality_mismatch | Tablet and ABC logs do not overlap in this window | Emerging | Zero instructional candidates | draft | _Pending_ |
| ENGAGEMENT_STEADY | CELEBRATE_STEADY_COMMUNICATION | reinforcement_differential | Differential reinforcement | Moderate | — | draft | _Pending_ |
| REGULATION_REQUESTS_FREQUENT | ENABLE_REGULATION_MODE, REVIEW_SENSORY_ENVIRONMENT | self_regulation | Self-regulation and co-regulation strategies | Moderate | Frequent regulation requests may indicate under-supported environment | draft | _Pending_ |

## Intervention catalog cross-reference

| interventionId | citationKey | abaEvidenceCitation | strength |
|----------------|-------------|---------------------|----------|
| PRE_TRANSITION_VISUAL_SCHEDULE | visual_schedule_transition | Visual activity schedules (Cohen & Sloan, 2007) | Strong |
| REDUCE_TABLET_COMPLEXITY | demand_reduction | Demand reduction / task modification | Moderate |
| PRACTICE_COMMUNICATION_PHRASES | mand_training | Mand training / FCT | Strong |
| START_SHORT_LEARN_LESSON | errorless_learning | Errorless learning / discrete trial | Moderate |
| ENABLE_REGULATION_MODE | self_regulation | Co-regulation and calming strategies | Moderate |
| PREPARE_QUIET_SPACE | recovery_regulation | Post-incident recovery environment | Moderate |
| LOG_ABC_WITH_CONTEXT_TAGS | abc_data_collection | Structured ABC data collection | Strong |
| REVIEW_SENSORY_ENVIRONMENT | sensory_assessment | Environmental modification | Emerging |
| CELEBRATE_STEADY_COMMUNICATION | reinforcement_differential | DRA / positive reinforcement | Moderate |
| PAIR_ESCAPE_LOOP_WITH_REQUESTING | geiger2010_fct_escape | FCT for escape-maintained behavior | Strong |

## Review cadence

- **Quarterly:** full table review
- **After major outcome data review:** update strength ratings
- **Before any production release:** BCBA full rule set sign-off
