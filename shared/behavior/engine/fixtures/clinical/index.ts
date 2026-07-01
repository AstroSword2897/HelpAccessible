export { escapeLoopCase as escape_maintained_fct_case } from "../goldenMaster";
export { severityRisingCase as severity_rising_regulation_case } from "../goldenMaster";
export { lowRecoveryCase as low_recovery_quiet_space_case } from "../goldenMaster";

/** Post-completion boost — engine context with recent completion */
export const completion_boost_case = {
  id: "completion_boost",
  engineContext: {
    lastCompletedAtByIntervention: {
      ENABLE_REGULATION_MODE: new Date("2026-05-27T10:00:00Z").toISOString(),
    },
    completionCountsSince28d: { ENABLE_REGULATION_MODE: 1 },
    recommendationCountsSince28d: { ENABLE_REGULATION_MODE: 1 },
  },
  applyOutcomeFeedback: true,
};

/** Neglect escalation — recommended 3×, 0 completions */
export const neglect_escalation_case = {
  id: "neglect_escalation",
  engineContext: {
    recommendationCountsSince28d: { ENABLE_REGULATION_MODE: 3 },
    completionCountsSince28d: { ENABLE_REGULATION_MODE: 0 },
  },
  applyOutcomeFeedback: true,
};
