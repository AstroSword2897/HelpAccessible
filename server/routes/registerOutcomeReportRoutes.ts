/**
 * Consolidation package 4 (docs/behavior/CAREGIVER_GUIDANCE.md §1, ADR-019 §4): caregiver outcome reports.
 * - POST /api/behavior/outcome-reports: the caregiver of the child records "Tried it", "Helped", "Didn't help",
 *   "Not a fit" or "Needs support" for an idea, optionally naming the plan item (which must be this child's and for
 *   the same idea).
 * - GET /api/behavior/outcome-reports?childId=&windowDays=: the caregiver's view of the child's reports in the window,
 *   newest first, plus `latest`: the newest report per (idea, plan item) at any age, so a review report never expires.
 * D1: a report about an item that a plan replace removed carries `previousPlan`: that item and the replaced plan's
 *   goals, from this child's replace record only. The page shows it as a suggestion, never as the new item's report.
 * A report is not a completion: it starts no cooldown, has no adaptive effect, and does not touch the BLM pipeline
 * cache. No BLM, crisis or rule-effectiveness module reads it (outcomeReportIsolation.test.ts).
 */
import type { Express, Request, Response } from "express";
import { z } from "zod";
import {
  MAX_PREVIOUS_PLAN_GOALS,
  VERSION_OUTCOME_REPORTS,
  type PreviousPlan,
  outcomeReportBodySchema,
  outcomeReportListQuerySchema,
  outcomeReportListResponseSchema,
  outcomeReportSchema,
} from "@shared/behavior/outcomeReportSchemas";
import { api } from "@shared/routes";
import type { CarePlanReplaceAuditRow, CaregiverOutcomeReportRow } from "@shared/schema";
import { storage as defaultStorage } from "../storage";
import type { IStorage } from "../storage/types";
import { requireCaregiver } from "../phase4Middleware";
import { assertOwnsChild } from "../security/authMiddleware";
import { behaviorAbcWriteLimit, behaviorReadRateLimit } from "../security/rateLimit";
import { requireAuth } from "./httpContext";
import { planItemRefusal } from "./planItemCheck";
import { logger } from "../log";

export const OUTCOME_REPORTS_PATH = api.behaviorOutcomeReports.create.path;
const DAY_MS = 24 * 60 * 60 * 1000;

/** One item of a replace record's `prior_items_json` snapshot; anything else in it is ignored. */
const snapshotItemSchema = z.object({ id: z.number(), goalText: z.string() });

function snapshotGoals(record: CarePlanReplaceAuditRow | undefined): Array<{ id: number; goalText: string }> {
  if (!record) return [];
  return record.priorItemsJson.flatMap((entry) => {
    const parsed = snapshotItemSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

/** D1: where a report came from, when a plan replace removed its item; null otherwise. */
function previousPlanOf(row: CaregiverOutcomeReportRow, records: ReadonlyMap<number, CarePlanReplaceAuditRow>): PreviousPlan | null {
  if (row.previousPlanItemId == null) return null;
  const record = row.previousPlanReplaceId == null ? undefined : records.get(row.previousPlanReplaceId);
  const items = snapshotGoals(record);
  return {
    planItemId: row.previousPlanItemId,
    itemGoal: items.find((i) => i.id === row.previousPlanItemId)?.goalText ?? null,
    replacedAt: record ? record.replacedAt.toISOString() : null,
    goals: items.slice(0, MAX_PREVIOUS_PLAN_GOALS).map((i) => i.goalText),
  };
}

const toWire = (row: CaregiverOutcomeReportRow, records: ReadonlyMap<number, CarePlanReplaceAuditRow> = new Map()) =>
  outcomeReportSchema.parse({ ...row, previousPlan: previousPlanOf(row, records), reportedAt: row.reportedAt.toISOString() });

/** The replace records the reports name, for this child only. */
async function replaceRecordsFor(storage: IStorage, childId: number, rows: readonly CaregiverOutcomeReportRow[]) {
  const ids = [...new Set(rows.flatMap((r) => (r.previousPlanReplaceId == null ? [] : [r.previousPlanReplaceId])))];
  const records = await storage.listCarePlanReplaceAudits(childId, ids);
  return new Map(records.map((r) => [r.id, r]));
}

/** The child, when it exists and the signed-in user owns it; otherwise the response is already sent. */
async function ownedChild(storage: IStorage, req: Request, res: Response, childId: number): Promise<boolean> {
  const child = await storage.getChildProfile(childId);
  if (!child) {
    res.status(404).json({ message: "Child not found" });
    return false;
  }
  return assertOwnsChild(req.sessionUser!.id, child.userId, res);
}

export function registerOutcomeReportRoutes(app: Express, storage: IStorage = defaultStorage): void {
  app.post(OUTCOME_REPORTS_PATH, behaviorAbcWriteLimit, async (req: Request, res: Response) => {
    try {
      if (!requireAuth(req, res) || !requireCaregiver(req, res)) return;
      const parsed = outcomeReportBodySchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid body" });
      const { childId, interventionId, carePlanItemId, report } = parsed.data;
      if (!(await ownedChild(storage, req, res, childId))) return;

      const refusal = await planItemRefusal(storage, childId, carePlanItemId, interventionId);
      if (refusal) return res.status(refusal.status).json({ message: refusal.message });

      const row = await storage.recordCaregiverOutcomeReport({
        childId,
        interventionId,
        carePlanItemId: carePlanItemId ?? null,
        report,
      });
      return res.status(201).json(toWire(row));
    } catch (err) {
      logger.error({ err }, "[behavior/outcome-reports] record failed");
      return res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(OUTCOME_REPORTS_PATH, behaviorReadRateLimit, async (req: Request, res: Response) => {
    try {
      if (!requireAuth(req, res) || !requireCaregiver(req, res)) return;
      const parsed = outcomeReportListQuerySchema.safeParse(req.query);
      if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid query" });
      const { childId, windowDays } = parsed.data;
      if (!(await ownedChild(storage, req, res, childId))) return;

      const [rows, latest] = await Promise.all([
        storage.listCaregiverOutcomeReports(childId, new Date(Date.now() - windowDays * DAY_MS)),
        storage.listLatestCaregiverOutcomeReports(childId),
      ]);
      const records = await replaceRecordsFor(storage, childId, [...rows, ...latest]);
      return res.json(
        outcomeReportListResponseSchema.parse({
          schemaVersion: VERSION_OUTCOME_REPORTS,
          childId,
          windowDays,
          reports: rows.map((r) => toWire(r, records)),
          latest: latest.map((r) => toWire(r, records)),
        }),
      );
    } catch (err) {
      logger.error({ err }, "[behavior/outcome-reports] list failed");
      return res.status(500).json({ message: "Internal Server Error" });
    }
  });
}
