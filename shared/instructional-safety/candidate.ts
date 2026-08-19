import { z } from "zod";
import { strategyIdSchema } from "./strategyIds";
import { learnerSupportActionSchema, learnerSupportSourceSchema } from "./learnerSupportActions";

export const instructionalCandidateSourceSchema = z.enum([
  "adaptive_policy",
  "heuristic",
  "behavior_intervention",
  "instructional_ladder",
  "learner_support",
  "ml",
]);
export type InstructionalCandidateSource = z.infer<typeof instructionalCandidateSourceSchema>;

/** Engines emit this. Candidates must not carry a self-declared safetyCritical flag. */
export const instructionalSafetyCandidateSchema = z.object({
  source: instructionalCandidateSourceSchema,
  actionId: z.string().min(1),
  strategyId: strategyIdSchema.optional(),
  payload: z.unknown(),
  mlTargetLabel: z.string().optional(),
  learnerSupportAction: learnerSupportActionSchema.optional(),
  learnerSupportSource: learnerSupportSourceSchema.optional(),
});
export type InstructionalCandidate = z.infer<typeof instructionalSafetyCandidateSchema>;
export type InstructionalSafetyCandidate = InstructionalCandidate;
