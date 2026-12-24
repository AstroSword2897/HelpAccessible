/** Consolidation package 4 storage (Postgres): caregiver outcome reports (ADR-019 §4). Child data, keyed by child_id. */
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import {
  carePlanReplaceAudit,
  caregiverOutcomeReports,
  type CarePlanReplaceAuditRow,
  type CaregiverOutcomeReportRow,
  type InsertCaregiverOutcomeReport,
} from "@shared/schema";
import { MAX_LISTED_OUTCOME_REPORTS } from "@shared/behavior/outcomeReportSchemas";
import { requireDatabase } from "../helpers";

export async function recordCaregiverOutcomeReport(row: InsertCaregiverOutcomeReport): Promise<CaregiverOutcomeReportRow> {
  const db = requireDatabase();
  const [inserted] = await db
    .insert(caregiverOutcomeReports)
    .values({ ...row, reportedAt: row.reportedAt ?? new Date() })
    .returning();
  return inserted;
}

export async function listCaregiverOutcomeReports(childId: number, since: Date): Promise<CaregiverOutcomeReportRow[]> {
  const db = requireDatabase();
  return db
    .select()
    .from(caregiverOutcomeReports)
    .where(and(eq(caregiverOutcomeReports.childId, childId), gte(caregiverOutcomeReports.reportedAt, since)))
    .orderBy(desc(caregiverOutcomeReports.reportedAt), desc(caregiverOutcomeReports.id))
    .limit(MAX_LISTED_OUTCOME_REPORTS);
}

export async function listLatestCaregiverOutcomeReports(childId: number): Promise<CaregiverOutcomeReportRow[]> {
  const db = requireDatabase();
  return db
    // D1: a report from a replaced plan (previous_plan_item_id) is its own group, apart from one that never named an item.
    .selectDistinctOn([caregiverOutcomeReports.interventionId, caregiverOutcomeReports.carePlanItemId, caregiverOutcomeReports.previousPlanItemId])
    .from(caregiverOutcomeReports)
    .where(eq(caregiverOutcomeReports.childId, childId))
    .orderBy(
      caregiverOutcomeReports.interventionId,
      caregiverOutcomeReports.carePlanItemId,
      caregiverOutcomeReports.previousPlanItemId,
      desc(caregiverOutcomeReports.reportedAt),
      desc(caregiverOutcomeReports.id),
    )
    .limit(MAX_LISTED_OUTCOME_REPORTS);
}

/** D1: the replace records these reports name, for this child only (a record of another child is never returned). */
export async function listCarePlanReplaceAudits(childId: number, ids: readonly number[]): Promise<CarePlanReplaceAuditRow[]> {
  if (ids.length === 0) return [];
  const db = requireDatabase();
  return db
    .select()
    .from(carePlanReplaceAudit)
    .where(and(eq(carePlanReplaceAudit.childId, childId), inArray(carePlanReplaceAudit.id, [...ids])));
}
