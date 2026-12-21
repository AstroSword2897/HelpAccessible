import { z } from "zod";
import { interventionIdSchema } from "./interventionCatalog";

export const VERSION_APPLY_RECS = "1.0.0";
export const VERSION_COMPLETE = "1.0.0";
export const VERSION_OUTCOMES = "1.0.0";

const isoDateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoDateTimeStr = z.string().datetime();
const skipReason = z.enum(["already_active", "within_cooldown", "no_template", "gate_refused"]);
const completionSource = z.enum(["manual", "inferred"]);
const trendDirection = z.enum(["rising", "falling", "stable", "insufficient_data"]);

export const applyRecommendationsBodySchema = z
  .object({
    childId: z.number().int().positive().optional(),
    // Preferred (BLM-D-01, ARC-02): the ids of the ideas the parent saw. The server applies only these, and answers
    // 409 RECOMMENDATIONS_CHANGED when any of them is no longer recommended.
    interventionIds: z.array(interventionIdSchema).min(1).max(6).optional(),
    // Kept for compatibility; ranks are recomputed at request time, so ids are safer.
    recommendationRanks: z.array(z.number().int().positive()).min(1).max(6).optional(),
    idempotencyKey: z.string().min(8).max(128).optional(),
  })
  .strict()
  .refine((b) => !(b.interventionIds && b.recommendationRanks), {
    message: "Send interventionIds or recommendationRanks, not both.",
  });

export const applyRecommendationsResponseSchema = z.object({
  schemaVersion: z.literal(VERSION_APPLY_RECS),
  childId: z.number().int().positive(),
  appliedAt: isoDateTimeStr,
  inserted: z.array(
    z.object({
      id: z.number().int().positive(),
      interventionId: interventionIdSchema,
      goalText: z.string(),
      sourceRuleId: z.string(),
      reviewDate: isoDateString,
    }),
  ),
  skipped: z.array(
    z.object({
      interventionId: z.string(),
      reason: skipReason,
      existingItemId: z.number().int().positive().optional(),
      message: z.string().optional(),
    }),
  ),
  carePlanItemCount: z.number().int().nonnegative(),
});

export const interventionCompleteBodySchema = z
  .object({
    childId: z.number().int().positive().optional(),
    interventionId: interventionIdSchema,
    completedAt: isoDateTimeStr.optional(),
    source: completionSource.default("manual"),
    carePlanItemId: z.number().int().positive().optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const interventionCompleteResponseSchema = z.object({
  schemaVersion: z.literal(VERSION_COMPLETE),
  completionId: z.number().int().positive(),
  interventionId: interventionIdSchema,
  childId: z.number().int().positive(),
  completedAt: isoDateTimeStr,
  source: completionSource,
  isDuplicate: z.boolean(),
  affectsRecommendations: z.boolean(),
  cooldownExpiresAt: isoDateTimeStr.optional(),
});

export const outcomesQuerySchema = z
  .object({
    childId: z.coerce.number().int().positive().optional(),
    windowDays: z.coerce.number().int().min(7).max(90).default(28),
  })
  .strict();

export const outcomeResponseSchema = z.object({
  schemaVersion: z.literal(VERSION_OUTCOMES),
  childId: z.number().int().positive(),
  windowDays: z.number().int(),
  computedAt: isoDateTimeStr,
  adherence7d: z.object({
    completedCount: z.number().int().nonnegative(),
    recommendedCount: z.number().int().nonnegative(),
    rate: z.number().min(0).max(1),
    byIntervention: z.record(
      z.string(),
      z.object({
        interventionTitle: z.string(),
        recommended: z.number().int().nonnegative(),
        completed: z.number().int().nonnegative(),
        rate: z.number().min(0).max(1),
        lastCompletedAt: isoDateTimeStr.nullable(),
      }),
    ),
    dataQualityNote: z.string().nullable(),
  }),
  frequencyTrend: z.object({
    weeks: z.array(
      z.object({
        weekStart: isoDateString,
        weekEnd: isoDateString,
        abcCount: z.number().int().nonnegative(),
        highCount: z.number().int().nonnegative(),
      }),
    ),
    direction: trendDirection,
    slopeEventsPerWeek: z.number(),
    sufficientData: z.boolean(),
  }),
  regulationTrend: z.object({
    weeks: z.array(
      z.object({
        weekStart: isoDateString,
        weekEnd: isoDateString,
        enterCount: z.number().int().nonnegative(),
        exitCount: z.number().int().nonnegative(),
        completedExitRate: z.number().min(0).max(1).nullable(),
      }),
    ),
    direction: trendDirection,
    sufficientData: z.boolean(),
  }),
  recentCompletions: z.array(
    z.object({
      completionId: z.number().int().positive(),
      interventionId: interventionIdSchema,
      title: z.string(),
      completedAt: isoDateTimeStr,
      source: completionSource,
    }),
  ),
  activePatternCount: z.number().int().nonnegative(),
  escalatedInterventionIds: z.array(interventionIdSchema),
});

export type ApplyRecommendationsBody = z.infer<typeof applyRecommendationsBodySchema>;
export type ApplyRecommendationsResponse = z.infer<typeof applyRecommendationsResponseSchema>;
export type InterventionCompleteBody = z.infer<typeof interventionCompleteBodySchema>;
export type InterventionCompleteResponse = z.infer<typeof interventionCompleteResponseSchema>;
export type OutcomeResponse = z.infer<typeof outcomeResponseSchema>;
