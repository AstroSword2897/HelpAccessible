/** Consolidation package 4 storage (Postgres): caregiver outcome reports (ADR-019 §4). Child data, keyed by child_id. */
import { and, desc, eq, gte } from "drizzle-orm";
import { caregiverOutcomeReports, type CaregiverOutcomeReportRow, type InsertCaregiverOutcomeReport } from "@shared/schema";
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
    .selectDistinctOn([caregiverOutcomeReports.interventionId, caregiverOutcomeReports.carePlanItemId])
    .from(caregiverOutcomeReports)
    .where(eq(caregiverOutcomeReports.childId, childId))
    .orderBy(
      caregiverOutcomeReports.interventionId,
      caregiverOutcomeReports.carePlanItemId,
      desc(caregiverOutcomeReports.reportedAt),
      desc(caregiverOutcomeReports.id),
    )
    .limit(MAX_LISTED_OUTCOME_REPORTS);
}
