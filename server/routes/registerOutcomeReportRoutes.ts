/**
 * Consolidation package 4 (docs/behavior/CAREGIVER_GUIDANCE.md §1, ADR-019 §4): caregiver outcome reports.
 * - POST /api/behavior/outcome-reports: the caregiver of the child records "Tried it", "Helped", "Didn't help",
 *   "Not a fit" or "Needs support" for an idea, optionally naming the plan item (which must be this child's and for
 *   the same idea).
 * - GET /api/behavior/outcome-reports?childId=&windowDays=: the caregiver's view of the child's reports in the window,
 *   newest first, plus `latest`: the newest report per (idea, plan item) at any age, so a review report never expires.
 * A report is not a completion: it starts no cooldown, has no adaptive effect, and does not touch the BLM pipeline
 * cache. No BLM, crisis or rule-effectiveness module reads it (outcomeReportIsolation.test.ts).
 */
import type { Express, Request, Response } from "express";
import {
  VERSION_OUTCOME_REPORTS,
  outcomeReportBodySchema,
  outcomeReportListQuerySchema,
  outcomeReportListResponseSchema,
  outcomeReportSchema,
} from "@shared/behavior/outcomeReportSchemas";
import { api } from "@shared/routes";
import type { CaregiverOutcomeReportRow } from "@shared/schema";
import { storage as defaultStorage } from "../storage";
import type { IStorage } from "../storage/types";
import { requireCaregiver } from "../phase4Middleware";
import { assertOwnsChild } from "../security/authMiddleware";
import { behaviorAbcWriteLimit, behaviorReadRateLimit } from "../security/rateLimit";
import { requireAuth } from "./httpContext";

export const OUTCOME_REPORTS_PATH = api.behaviorOutcomeReports.create.path;
const DAY_MS = 24 * 60 * 60 * 1000;

const toWire = (row: CaregiverOutcomeReportRow) =>
  outcomeReportSchema.parse({ ...row, reportedAt: row.reportedAt.toISOString() });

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

      if (carePlanItemId !== undefined) {
        const item = (await storage.listCarePlanItems(childId)).find((i) => i.id === carePlanItemId);
        if (!item) return res.status(403).json({ message: "carePlanItemId does not belong to this child" });
        if (item.interventionId !== interventionId) {
          return res.status(422).json({ message: "carePlanItemId is for a different idea" });
        }
      }

      const row = await storage.recordCaregiverOutcomeReport({
        childId,
        interventionId,
        carePlanItemId: carePlanItemId ?? null,
        report,
      });
      return res.status(201).json(toWire(row));
    } catch (err) {
      console.error("[behavior/outcome-reports] record failed", err);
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
      return res.json(
        outcomeReportListResponseSchema.parse({
          schemaVersion: VERSION_OUTCOME_REPORTS,
          childId,
          windowDays,
          reports: rows.map(toWire),
          latest: latest.map(toWire),
        }),
      );
    } catch (err) {
      console.error("[behavior/outcome-reports] list failed", err);
      return res.status(500).json({ message: "Internal Server Error" });
    }
  });
}
