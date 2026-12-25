/** Consolidation package 4 storage in memory, matching Postgres. Rows carry childId, so account deletion sweeps them. */
import type { CarePlanReplaceAuditRow, CaregiverOutcomeReportRow, InsertCaregiverOutcomeReport } from "@shared/schema";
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
    previousPlanItemId: null,
    previousPlanReplaceId: null,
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
    // D1: a report from a replaced plan is its own group, apart from one that never named an item.
    const key = `${row.interventionId}|${row.carePlanItemId ?? ""}|${row.previousPlanItemId ?? ""}`;
    if (!latest.has(key)) latest.set(key, row); // the list is newest first
  }
  return [...latest.values()];
}

/** D1: the replace records these reports name, for this child only (a record of another child is never returned). */
export async function listCarePlanReplaceAudits(
  store: MemoryStorage,
  childId: number,
  ids: readonly number[],
): Promise<CarePlanReplaceAuditRow[]> {
  const wanted = new Set(ids);
  return store.carePlanReplaceAuditList.filter((a) => a.childId === childId && wanted.has(a.id)) as CarePlanReplaceAuditRow[];
}
