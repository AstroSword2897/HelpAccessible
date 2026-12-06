/**
 * ADR-019: the feedback contract. One vocabulary, defined once, for:
 * - recommendation lineage (generated → displayed → selected → gate allowed/refused → applied);
 * - intervention status (computed by engine/outcomeCalibration.ts, validated by interventionRules.ts);
 * - what the caregiver card shows for each status;
 * - caregiver outcome reports (kept separate from completion; they never change BLM decisions).
 *
 * Types come from the Zod schemas (z.infer), so calculation and validation can't drift apart. Wording is the
 * owner-approved copy (2026-11-22). This module has no behaviour of its own and imports nothing from the BLM.
 */
import { z } from "zod";

/** The six recommendation states. Each consumer reads the state it means (ADR-019 §2). */
export const RECOMMENDATION_LINEAGE_STATES = [
  "generated",
  "displayed",
  "selected",
  "gate_allowed",
  "gate_refused",
  "applied",
] as const;
export const recommendationLineageStateSchema = z.enum(RECOMMENDATION_LINEAGE_STATES);
export type RecommendationLineageState = z.infer<typeof recommendationLineageStateSchema>;

/**
 * What one apply snapshot records about each lineage state (Package 2). `generated` stays in the snapshot's
 * recommendationIds. `inPlan` is every active care-plan intervention after the apply (adopted now or before): the only
 * set crisis neglect may read.
 */
export const recommendationLineageSchema = z.object({
  displayed: z.array(z.string()),
  selected: z.array(z.string()),
  gateAllowed: z.array(z.string()),
  gateRefused: z.array(z.string()),
  applied: z.array(z.string()),
  inPlan: z.array(z.string()),
});
export type RecommendationLineage = z.infer<typeof recommendationLineageSchema>;

/** A frozen empty list: a push on it throws instead of changing every snapshot that shares it. */
const frozenEmpty = (): string[] => Object.freeze([]) as unknown as string[];

/**
 * The lineage of a snapshot written without one (insertOutcomeSnapshot and the apply transaction in
 * server/storage/{db,memory}/behavior.ts): nothing known, so nothing is treated as seen or adopted. The memory store
 * shares this one object by reference, so it and each of its arrays are frozen. (Rows from before migration 086 get
 * the jsonb column default instead.)
 */
export const EMPTY_RECOMMENDATION_LINEAGE: RecommendationLineage = Object.freeze({
  displayed: frozenEmpty(),
  selected: frozenEmpty(),
  gateAllowed: frozenEmpty(),
  gateRefused: frozenEmpty(),
  applied: frozenEmpty(),
  inPlan: frozenEmpty(),
}) as RecommendationLineage;

/**
 * Intervention status. Only a care-plan item can be in_plan, practising or stalled; anything not in the plan is new
 * (ADR-019 §3). A recent completion records an attempt, not a result.
 */
export const interventionFeedbackStatusSchema = z.enum(["new", "in_plan", "practising", "stalled"]);
export type InterventionFeedbackStatus = z.infer<typeof interventionFeedbackStatusSchema>;

/** Feedback for one intervention, from its own records only. */
export const interventionFeedbackSchema = z.object({
  status: interventionFeedbackStatusSchema,
  lastCompletedAt: z.string().datetime().optional(),
  /** Present when the caregiver should be asked what is in the way (stalled). */
  reviewPrompt: z.literal("barriers").optional(),
  /** The measurable goal: the care-plan item's goal, or the template goal when not in the plan. */
  suggestedTarget: z.string().optional(),
  /** The care-plan item's review date (YYYY-MM-DD), when in the plan. */
  nextReviewAt: z.string().optional(),
});
export type InterventionFeedback = z.infer<typeof interventionFeedbackSchema>;

/** What the caregiver's card shows (ADR-019 §3). "Going well" is retired: a completion is not a result. */
export const caregiverCardStateSchema = z.enum(["suggested", "in_plan", "tried_recently", "needs_review"]);
export type CaregiverCardState = z.infer<typeof caregiverCardStateSchema>;

export const CAREGIVER_CARD_STATE_LABELS: Readonly<Record<CaregiverCardState, string>> = {
  suggested: "Suggested",
  in_plan: "In your plan",
  tried_recently: "Tried recently",
  needs_review: "Needs review",
};

const CARD_STATE_BY_STATUS: Readonly<Record<InterventionFeedbackStatus, CaregiverCardState>> = {
  new: "suggested",
  in_plan: "in_plan",
  practising: "tried_recently",
  stalled: "needs_review",
};

export function cardStateForStatus(status: InterventionFeedbackStatus): CaregiverCardState {
  return CARD_STATE_BY_STATUS[status];
}

/**
 * A caregiver's report about an attempt (ADR-019 §4). Stored separately from completion; outcome context only, never
 * clinical validation, and never an input to BLM eligibility, ranking or confidence.
 */
export const caregiverOutcomeReportSchema = z.enum(["tried", "helped", "did_not_help", "not_a_fit", "needs_support"]);
export type CaregiverOutcomeReport = z.infer<typeof caregiverOutcomeReportSchema>;

export const CAREGIVER_OUTCOME_REPORT_LABELS: Readonly<Record<CaregiverOutcomeReport, string>> = {
  tried: "Tried it",
  helped: "Helped",
  did_not_help: "Didn't help",
  not_a_fit: "Not a fit",
  needs_support: "Needs support",
};

/** Who owns each caregiver-facing output (ADR-019 §1). */
export const FEEDBACK_OWNERS = {
  caregiverRecommendations: "blm_behind_safety_gate",
  learnerJourney: "skill_progress_only",
  instructionalApproval: "instructional_review_queue",
  evidenceMarks: "rag_evidence_feedback",
  crisis: "independent_safety_path",
  professionalReview: "therapist_review_channel",
} as const;
