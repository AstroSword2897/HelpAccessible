/**
 * Consolidation package 4 (docs/behavior/CAREGIVER_GUIDANCE.md): wire schemas for caregiver outcome reports. The report
 * vocabulary comes from the feedback contract (ADR-019 §4). A report is outcome context only: no BLM module reads it.
 */
import { z } from "zod";
import { caregiverOutcomeReportSchema } from "./feedbackContract";
import { interventionIdSchema } from "./interventionCatalog";

/** 1.1.0 (D1): each report says whether it came from a replaced plan (`previousPlan`). */
export const VERSION_OUTCOME_REPORTS = "1.1.0";
/** Most reports one list returns (newest first). */
export const MAX_LISTED_OUTCOME_REPORTS = 200;

/** No free text: a report is one of the approved choices, so nothing identifying is stored. */
export const outcomeReportBodySchema = z
  .object({
    childId: z.number().int().positive(),
    interventionId: interventionIdSchema,
    carePlanItemId: z.number().int().positive().optional(),
    report: caregiverOutcomeReportSchema,
  })
  .strict();

/** Most goals of a previous plan the list returns for one report; the page shows fewer. */
export const MAX_PREVIOUS_PLAN_GOALS = 50;

/**
 * D1 (docs/backlog/D1-previous-plan-report-suggestions.md): the plan a report came from, when a plan replace removed
 * the item it was about. The plan is named by its goals. `replacedAt` is null and `goals` empty when that replace
 * record is gone; the report still came from a previous plan.
 */
export const previousPlanSchema = z.object({
  planItemId: z.number().int().positive(),
  itemGoal: z.string().nullable(),
  replacedAt: z.string().datetime().nullable(),
  goals: z.array(z.string()).max(MAX_PREVIOUS_PLAN_GOALS),
});

export const outcomeReportSchema = z.object({
  id: z.number().int().positive(),
  childId: z.number().int().positive(),
  interventionId: interventionIdSchema,
  carePlanItemId: z.number().int().positive().nullable(),
  /** D1: null for a report about the current plan, or one that never named a plan item. */
  previousPlan: previousPlanSchema.nullable(),
  report: caregiverOutcomeReportSchema,
  reportedAt: z.string().datetime(),
});

export const outcomeReportListQuerySchema = z
  .object({
    childId: z.coerce.number().int().positive(),
    windowDays: z.coerce.number().int().min(7).max(90).default(28),
  })
  .strict();

export const outcomeReportListResponseSchema = z.object({
  schemaVersion: z.literal(VERSION_OUTCOME_REPORTS),
  childId: z.number().int().positive(),
  windowDays: z.number().int(),
  reports: z.array(outcomeReportSchema),
  /** The newest report for each (idea, plan item) pair at any age: what the plan's placement reads. */
  latest: z.array(outcomeReportSchema),
});

export type OutcomeReportBody = z.infer<typeof outcomeReportBodySchema>;
export type OutcomeReport = z.infer<typeof outcomeReportSchema>;
export type PreviousPlan = z.infer<typeof previousPlanSchema>;
export type OutcomeReportListResponse = z.infer<typeof outcomeReportListResponseSchema>;
