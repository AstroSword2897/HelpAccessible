import { z } from "zod";
import { instructionalSafetyCandidateSchema } from "./candidate";
import { evidenceTierSchema, reviewStateSchema } from "./evidenceTiers";
import { instructionalExplanationSchema } from "./explanations";
import { strategyIdSchema } from "./strategyIds";

export const instructionalSafetyReasonSchema = z.enum([
  "approved",
  "not_approved",
  "expired",
  "insufficient_evidence",
  "unmapped_strategy",
  "halt_active",
  "safety_path_halted",
  "safety_critical_accommodation",
  "learner_requested",
  "learner_opt_out",
  "pilot_disabled",
  "choice_limit_violation",
  "communication_safety_violation",
  "banned_ml_target",
  // Plan 2.1 (A-12): the BLM pattern→intervention pair has no BCBA sign-off for the current rule-set version.
  "unsigned_rule",
  // A-13: the intervention needs a feature that is off in this release (e.g. a Learn lesson with Learn & Play off).
  "feature_off",
]);
export type InstructionalSafetyReason = z.infer<typeof instructionalSafetyReasonSchema>;

export const instructionalSafetyDecisionSchema = z.object({
  actionId: z.string().min(1),
  strategyId: strategyIdSchema.nullable(),
  source: instructionalSafetyCandidateSchema.shape.source,
  eligible: z.boolean(),
  applied: z.boolean(),
  requiresHumanReview: z.boolean(),
  reviewState: reviewStateSchema,
  evidenceTier: evidenceTierSchema,
  reason: instructionalSafetyReasonSchema,
  explanation: instructionalExplanationSchema.optional(),
  fallbackAction: z.string().optional(),
  candidate: instructionalSafetyCandidateSchema,
});
export type InstructionalSafetyDecision = z.infer<typeof instructionalSafetyDecisionSchema>;
