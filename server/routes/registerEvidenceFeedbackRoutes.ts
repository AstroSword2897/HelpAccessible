/**
 * Plan 5.F F-3: POST /api/behavior/evidence-feedback, a caregiver's helpful / not-helpful mark on a passage.
 * - Caregiver of the child only (child mode refuses it at the gate; therapists cannot mark).
 * - One mark per household, passage and week (a later mark that week replaces it).
 * - At most 30 marks per household per day (429 beyond).
 * - Synthetic-monitoring accounts are accepted and never recorded, so they cannot skew weights.
 * Marks feed only the passage weights (in shadow); they never touch recommendations.
 * - With `ragEvidence` off no passage is shown, so the endpoint is closed: 404 FEATURE_DISABLED, nothing read or
 *   written (RAG-F1, AUDIT-027).
 */
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { interventionIdSchema } from "@shared/behavior/interventionCatalog";
import { EvidenceWeighting } from "@shared/rag/evidenceWeights";
import { isSyntheticEmail } from "@shared/synthetics/email";
import { storage as defaultStorage } from "../storage";
import type { IStorage } from "../storage/types";
import { requireCaregiver } from "../phase4Middleware";
import { assertOwnsChild } from "../security/authMiddleware";
import { isoWeekStartOf } from "../rag/weeks";
import { isRagEvidenceEnabled } from "../rag/ragEnabled";
import { requireAuth } from "./httpContext";

export const evidenceFeedbackBodySchema = z
  .object({
    childId: z.number().int().positive(),
    evidenceId: z.string().regex(/^[a-z0-9][a-z0-9-]*:[a-z0-9-]+:\d+$/),
    interventionId: interventionIdSchema,
    helpful: z.boolean(),
  })
  .strict();

const DAY_MS = 24 * 60 * 60 * 1000;

export function registerEvidenceFeedbackRoutes(
  app: Express,
  storage: IStorage = defaultStorage,
  ragEnabled: () => boolean = isRagEvidenceEnabled,
): void {
  app.post("/api/behavior/evidence-feedback", async (req: Request, res: Response) => {
    if (!ragEnabled()) {
      return res.status(404).json({ error: { code: "FEATURE_DISABLED", message: "Source evidence is not enabled" } });
    }
    if (!requireAuth(req, res) || !requireCaregiver(req, res)) return;
    const parsed = evidenceFeedbackBodySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid body" });

    const child = await storage.getChildProfile(parsed.data.childId);
    if (!child) return res.status(404).json({ message: "Child not found" });
    if (!assertOwnsChild(req.sessionUser.id, child.userId, res)) return;

    if (isSyntheticEmail(req.sessionUser.email) || (await storage.getSyntheticAccountByUserId(req.sessionUser.id))) {
      return res.status(202).json({ recorded: false });
    }
    const now = new Date();
    const recent = await storage.countEvidenceFeedbackSince(req.sessionUser.id, new Date(now.getTime() - DAY_MS));
    if (recent >= EvidenceWeighting.maxMarksPerHouseholdPerDay) {
      return res.status(429).json({ message: "Thanks, that's enough feedback for today." });
    }
    await storage.recordEvidenceFeedback({
      ...parsed.data,
      householdId: req.sessionUser.id,
      weekStart: isoWeekStartOf(now),
    });
    res.status(201).json({ recorded: true });
  });
}
