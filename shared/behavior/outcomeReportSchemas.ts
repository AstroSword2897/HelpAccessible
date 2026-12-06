/**
 * Consolidation package 4 (docs/behavior/CAREGIVER_GUIDANCE.md): wire schemas for caregiver outcome reports. The report
 * vocabulary comes from the feedback contract (ADR-019 §4). A report is outcome context only: no BLM module reads it.
 */
import { z } from "zod";
import { caregiverOutcomeReportSchema } from "./feedbackContract";
import { interventionIdSchema } from "./interventionCatalog";

export const VERSION_OUTCOME_REPORTS = "1.0.0";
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

export const outcomeReportSchema = z.object({
  id: z.number().int().positive(),
  childId: z.number().int().positive(),
  interventionId: interventionIdSchema,
  carePlanItemId: z.number().int().positive().nullable(),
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
export type OutcomeReportListResponse = z.infer<typeof outcomeReportListResponseSchema>;
