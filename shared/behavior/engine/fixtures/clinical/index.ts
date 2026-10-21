export { escapeLoopCase as escape_maintained_fct_case } from "../goldenMaster";
export { severityRisingCase as severity_rising_regulation_case } from "../goldenMaster";
export { lowRecoveryCase as low_recovery_quiet_space_case } from "../goldenMaster";

/** Recent completion (C-2: the completed intervention is "practising"; pattern confidence unchanged) */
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

/** Stalled: in the plan, review date passed, never tried (C-2: steps back with a barriers prompt; name kept for history) */
export const neglect_escalation_case = {
  id: "neglect_escalation",
  engineContext: {
    carePlanByIntervention: {
      ENABLE_REGULATION_MODE: {
        appliedAt: new Date("2026-04-20T10:00:00Z").toISOString(),
        reviewDate: new Date("2026-05-20T10:00:00Z").toISOString(),
        goalText: "Offer regulation mode before escalation occurs.",
      },
    },
    completionCountsSince28d: { ENABLE_REGULATION_MODE: 0 },
  },
  applyOutcomeFeedback: true,
};
