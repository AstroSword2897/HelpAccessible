/**
 * Consolidation package 5 (docs/behavior/REPORTING_AND_REVIEW.md §1.3, F-08): the therapist review channel. A linked
 * therapist records a finding; the caregiver records a decision. Neither changes the care plan or settings: the
 * caregiver makes any change themselves. No BLM, crisis or rule-effectiveness module reads reviews.
 * Labels need owner approval (doc §2); they live only here.
 */
import { z } from "zod";
import { interventionIdSchema } from "./interventionCatalog";

export const THERAPIST_REVIEW_FINDINGS = ["no_concern", "concern", "suggested_change"] as const;
export const therapistReviewFindingSchema = z.enum(THERAPIST_REVIEW_FINDINGS);
export type TherapistReviewFinding = z.infer<typeof therapistReviewFindingSchema>;
export const THERAPIST_REVIEW_FINDING_LABELS: Readonly<Record<TherapistReviewFinding, string>> = {
  no_concern: "No concern",
  concern: "Concern",
  suggested_change: "Suggested change",
};

export const CAREGIVER_REVIEW_DECISIONS = ["agree", "not_now", "discuss"] as const;
export const caregiverReviewDecisionSchema = z.enum(CAREGIVER_REVIEW_DECISIONS);
export type CaregiverReviewDecision = z.infer<typeof caregiverReviewDecisionSchema>;
export const CAREGIVER_REVIEW_DECISION_LABELS: Readonly<Record<CaregiverReviewDecision, string>> = {
  agree: "Agree",
  not_now: "Not now",
  discuss: "Let's discuss",
};

export const reviewStatusSchema = z.enum(["requested", "reviewed"]);
export type ReviewStatus = z.infer<typeof reviewStatusSchema>;
export const reviewOpenedBySchema = z.enum(["caregiver", "therapist"]);

/** The therapist's note is the only free text in the channel; caregivers enter none. */
export const MAX_REVIEW_NOTE_CHARS = 1000;
export const MAX_LISTED_REVIEWS = 100;

/** A caregiver asks their therapist to look at an idea (or in general). */
export const reviewRequestBodySchema = z
  .object({
    childId: z.number().int().positive(),
    interventionId: interventionIdSchema.optional(),
    carePlanItemId: z.number().int().positive().optional(),
  })
  .strict()
  .refine((b) => b.carePlanItemId === undefined || b.interventionId !== undefined, {
    message: "carePlanItemId needs its interventionId",
  });

/** A therapist's review: answers an open request (requestId) or stands alone. */
export const therapistReviewBodySchema = z
  .object({
    requestId: z.number().int().positive().optional(),
    interventionId: interventionIdSchema.optional(),
    carePlanItemId: z.number().int().positive().optional(),
    finding: therapistReviewFindingSchema,
    note: z.string().trim().min(1).max(MAX_REVIEW_NOTE_CHARS).optional(),
  })
  .strict()
  .refine((b) => b.carePlanItemId === undefined || b.interventionId !== undefined, {
    message: "carePlanItemId needs its interventionId",
  });

export const reviewDecisionBodySchema = z.object({ decision: caregiverReviewDecisionSchema }).strict();

export const therapistReviewSchema = z.object({
  id: z.number().int().positive(),
  childId: z.number().int().positive(),
  openedBy: reviewOpenedBySchema,
  status: reviewStatusSchema,
  interventionId: interventionIdSchema.nullable(),
  carePlanItemId: z.number().int().positive().nullable(),
  finding: therapistReviewFindingSchema.nullable(),
  note: z.string().nullable(),
  reviewedAt: z.string().datetime().nullable(),
  decision: caregiverReviewDecisionSchema.nullable(),
  decidedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type TherapistReview = z.infer<typeof therapistReviewSchema>;

export const therapistReviewListSchema = z.object({ reviews: z.array(therapistReviewSchema) });
export type TherapistReviewList = z.infer<typeof therapistReviewListSchema>;
