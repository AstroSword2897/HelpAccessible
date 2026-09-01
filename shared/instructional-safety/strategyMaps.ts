import type { StrategyId } from "./strategyIds";

/** Adaptive policy / heuristic actionId → strategy. Frozen instructional policies stay mapped. */
export const POLICY_STRATEGY_MAP: Record<string, StrategyId> = {
  "safety-critical-overload": "sensory_reduction",
  "heuristic-minimal-overload": "sensory_reduction",
  "safety-high-sensory-load": "sensory_reduction",
  "support-slow-processing": "sensory_reduction",
  "stability-low-regulation": "break_offer",
  "stability-low-transition-readiness": "visual_schedule",
  "support-high-executive-need": "choice_making",
  "default-structured-aac": "visual_schedule",
  "default-focused-learning": "task_analysis",
  "heuristic-calm-regulation": "break_offer",
  "heuristic-structured-aac": "visual_schedule",
  "heuristic-focused-learning": "task_analysis",
};

export const INTERVENTION_STRATEGY_MAP: Record<string, StrategyId | null> = {
  PRE_TRANSITION_VISUAL_SCHEDULE: "visual_schedule",
  START_SHORT_LEARN_LESSON: "task_analysis",
  ENABLE_REGULATION_MODE: "break_offer",
  PREPARE_QUIET_SPACE: "break_offer",
  PAIR_ESCAPE_LOOP_WITH_REQUESTING: "choice_making",
  REDUCE_TABLET_COMPLEXITY: "sensory_reduction",
  PRACTICE_COMMUNICATION_PHRASES: "visual_prompt",
  LOG_ABC_WITH_CONTEXT_TAGS: null,
  REVIEW_SENSORY_ENVIRONMENT: "sensory_reduction",
  CELEBRATE_STEADY_COMMUNICATION: "mastered_content_review",
};

export const LADDER_STRATEGY_MAP: Record<string, StrategyId> = {
  "ladder-wait": "wait_time",
  "ladder-offer-hint": "visual_prompt",
  "ladder-show-worked-example": "worked_example",
  "ladder-independent-retry": "task_analysis",
  "ladder-reduce-complexity": "sensory_reduction",
  "ladder-learner-choice": "choice_making",
  "ladder-extend-wait": "wait_time",
  "ladder-offer-simplify": "sensory_reduction",
  "ladder-offer-break": "break_offer",
  "ladder-record-for-review": "generalization_probe",
  proposeTransition: "generalization_probe",
  "heuristic-progression-proposal": "generalization_probe",
};

/** Caregiver logging aid — display only; exempt from unmapped_strategy. */
export const NON_INSTRUCTIONAL_DISPLAY_ACTION_IDS = new Set(["LOG_ABC_WITH_CONTEXT_TAGS"]);

export const AUTO_LANDSCAPE_ACTION_IDS = new Set([
  "default-focused-learning",
  "default-structured-aac",
  "stability-low-regulation",
  "stability-low-transition-readiness",
  "heuristic-calm-regulation",
  "heuristic-structured-aac",
  "heuristic-focused-learning",
]);

export const AUTO_PROGRESSION_ACTION_IDS = new Set([
  "heuristic-progression-proposal",
  "proposeTransition",
]);

export const CHOICE_FLOOR_ACTION_IDS = new Set(["support-high-executive-need"]);
