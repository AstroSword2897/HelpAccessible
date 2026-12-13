/**
 * Package 3 (ADR-019 §1; P0-7, owner decision 2026-11-22): the only boundary deciding what of the Learner Journey
 * reaches people. The journey reports skill progress, milestones and learning history. Its next steps, behaviour-
 * function hypotheses and the inference list never reach caregivers or linked therapists; only the BLM, behind the
 * safety gate, recommends. The calculations stay in code, so a later governed route through sign-off can use them.
 * Returns a new object; the journey passed in is not changed.
 */
import type { LearnerJourneyResult } from "./types";

export function caregiverJourneyView(journey: LearnerJourneyResult): LearnerJourneyResult {
  const analysis = journey.analysis as LearnerJourneyResult["analysis"] & { inferences?: unknown[] };
  return {
    ...journey,
    // B5 results (inferenceValidation) describe the inferences, so they stay behind the same boundary.
    analysis: { ...analysis, inferences: [], inferenceValidation: [] } as LearnerJourneyResult["analysis"],
    feedback: {
      ...journey.feedback,
      skillFeedback: journey.feedback.skillFeedback.map((item) => ({ ...item, nextStep: null })),
      behaviorFeedback: [],
      nextStepRecommendations: [],
    },
  };
}
