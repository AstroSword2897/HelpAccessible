import type { BehaviorPatternId } from "../patternTaxonomy";
import type { InterventionId } from "../interventionCatalog";
import type { EvidenceLevel } from "./types";

/** Maps pattern IDs to evidence map rows — see docs/behavior-evidence-map.md */
export const PATTERN_EVIDENCE_META: Record<
  BehaviorPatternId,
  { citationKey: string; evidenceLevel: EvidenceLevel }
> = {
  SINGLE_EVENT_SITUATIONAL_SUPPORT: {
    citationKey: "visual_schedule_transition",
    evidenceLevel: "moderate",
  },
  A_B_HIGH_CORRELATION: { citationKey: "geiger2010_fct_escape", evidenceLevel: "strong" },
  A_B_HIGH_CORRELATION_ESCALATING: { citationKey: "geiger2010_fct_escape", evidenceLevel: "strong" },
  SEVERITY_RISING: { citationKey: "bcba_demand_reduction", evidenceLevel: "moderate" },
  SEVERITY_EASING: { citationKey: "reinforcement_differential", evidenceLevel: "moderate" },
  HIGH_CONTEXT_TAG_LOAD: { citationKey: "sensory_assessment", evidenceLevel: "emerging" },
  LOW_RECOVERY_RATE: { citationKey: "recovery_regulation", evidenceLevel: "moderate" },
  HIGH_PROMPT_DEPENDENCY: { citationKey: "prompt_fading", evidenceLevel: "moderate" },
  ENGAGEMENT_GAP: { citationKey: "data_quality_mismatch", evidenceLevel: "emerging" },
  INTERACTION_DATA_GAP: { citationKey: "data_quality_mismatch", evidenceLevel: "emerging" },
  ENGAGEMENT_STEADY: { citationKey: "reinforcement_differential", evidenceLevel: "moderate" },
  REGULATION_REQUESTS_FREQUENT: { citationKey: "self_regulation", evidenceLevel: "moderate" },
};

export const INTERVENTION_EVIDENCE_META: Record<
  InterventionId,
  { citationKey: string; evidenceLevel: EvidenceLevel }
> = {
  PRE_TRANSITION_VISUAL_SCHEDULE: { citationKey: "visual_schedule_transition", evidenceLevel: "strong" },
  REDUCE_TABLET_COMPLEXITY: { citationKey: "demand_reduction", evidenceLevel: "moderate" },
  PRACTICE_COMMUNICATION_PHRASES: { citationKey: "mand_training", evidenceLevel: "strong" },
  START_SHORT_LEARN_LESSON: { citationKey: "errorless_learning", evidenceLevel: "moderate" },
  ENABLE_REGULATION_MODE: { citationKey: "self_regulation", evidenceLevel: "moderate" },
  PREPARE_QUIET_SPACE: { citationKey: "recovery_regulation", evidenceLevel: "moderate" },
  LOG_ABC_WITH_CONTEXT_TAGS: { citationKey: "abc_data_collection", evidenceLevel: "strong" },
  REVIEW_SENSORY_ENVIRONMENT: { citationKey: "sensory_assessment", evidenceLevel: "emerging" },
  CELEBRATE_STEADY_COMMUNICATION: { citationKey: "reinforcement_differential", evidenceLevel: "moderate" },
  PAIR_ESCAPE_LOOP_WITH_REQUESTING: { citationKey: "geiger2010_fct_escape", evidenceLevel: "strong" },
};
