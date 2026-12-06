/** Consolidation package 4 storage in memory, matching Postgres. Rows carry childId, so account deletion sweeps them. */
import type { CaregiverOutcomeReportRow, InsertCaregiverOutcomeReport } from "@shared/schema";
import type { MemoryStorage } from "../MemoryStorage";
import { MAX_LISTED_OUTCOME_REPORTS } from "@shared/behavior/outcomeReportSchemas";

export async function recordCaregiverOutcomeReport(
  store: MemoryStorage,
  row: InsertCaregiverOutcomeReport,
): Promise<CaregiverOutcomeReportRow> {
  const inserted: CaregiverOutcomeReportRow = {
    id: store.nextCaregiverOutcomeReportId,
    childId: row.childId,
    interventionId: row.interventionId,
    carePlanItemId: row.carePlanItemId,
    report: row.report,
    reportedAt: row.reportedAt ?? new Date(),
  };
  store.nextCaregiverOutcomeReportId += 1;
  store.caregiverOutcomeReportsList = [...store.caregiverOutcomeReportsList, inserted];
  return inserted;
}

export async function listCaregiverOutcomeReports(
  store: MemoryStorage,
  childId: number,
  since: Date,
): Promise<CaregiverOutcomeReportRow[]> {
  return store.caregiverOutcomeReportsList
    .filter((r) => r.childId === childId && r.reportedAt >= since)
    .sort((a, b) => b.reportedAt.getTime() - a.reportedAt.getTime() || b.id - a.id)
    .slice(0, MAX_LISTED_OUTCOME_REPORTS);
}

export async function listLatestCaregiverOutcomeReports(store: MemoryStorage, childId: number): Promise<CaregiverOutcomeReportRow[]> {
  const latest = new Map<string, CaregiverOutcomeReportRow>();
  const newestFirst = store.caregiverOutcomeReportsList
    .filter((r) => r.childId === childId)
    .sort((a, b) => b.reportedAt.getTime() - a.reportedAt.getTime() || b.id - a.id);
  for (const row of newestFirst) {
    const key = `${row.interventionId}|${row.carePlanItemId ?? ""}`;
    if (!latest.has(key)) latest.set(key, row); // the list is newest first
  }
  return [...latest.values()];
}
