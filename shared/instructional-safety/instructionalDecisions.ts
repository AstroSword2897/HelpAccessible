import { z } from "zod";
import { instructionalSafetyDecisionSchema } from "./decision";

export const instructionalDecisionRowSchema = z.object({
  id: z.number().int(),
  childId: z.number().int(),
  decision: instructionalSafetyDecisionSchema,
  createdAt: z.preprocess((value) => (value instanceof Date ? value.toISOString() : value), z.string()),
});
export type InstructionalDecisionRow = z.infer<typeof instructionalDecisionRowSchema>;

export const instructionalReviewQueueKindSchema = z.enum([
  "goal_change",
  "low_independence",
  "safety_disclosure",
  "emerging_strategy",
  "accommodation_ineffective",
  "functional_support_plan",
  "play_comm_pattern",
  "vocabulary",
]);
export type InstructionalReviewQueueKind = z.infer<typeof instructionalReviewQueueKindSchema>;

export const instructionalReviewQueueStatusSchema = z.enum([
  "open",
  "approved",
  "edited",
  "declined",
  "contact_professional",
]);
export type InstructionalReviewQueueStatus = z.infer<typeof instructionalReviewQueueStatusSchema>;

export const instructionalReviewQueueRowSchema = z.object({
  id: z.number().int(),
  childId: z.number().int(),
  kind: instructionalReviewQueueKindSchema,
  payload: z.record(z.string(), z.unknown()),
  status: instructionalReviewQueueStatusSchema,
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  note: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type InstructionalReviewQueueRow = z.infer<typeof instructionalReviewQueueRowSchema>;
