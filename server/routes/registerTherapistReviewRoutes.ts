/**
 * Consolidation package 5 (docs/behavior/REPORTING_AND_REVIEW.md §1.3, F-08): the therapist review channel.
 *
 * Caregiver (owns the child):
 * - POST /api/behavior/reviews/requests: ask the linked therapist to look at an idea (no free text). An identical open
 *   request is returned instead of a second one.
 * - GET  /api/behavior/reviews?childId=: the child's requests and reviews, newest first.
 * - POST /api/behavior/reviews/:id/decision: Agree / Not now / Let's discuss, on a reviewed row only (409 otherwise).
 *   A later decision replaces an earlier one (for example "Let's discuss", then "Agree" after talking).
 * Therapist (active, unexpired link):
 * - GET  /api/therapist/children/:childId/reviews
 * - POST /api/therapist/children/:childId/reviews: a finding and optional note; answers an open request (requestId) or
 *   stands alone.
 *
 * Nothing here writes the care plan or the child's settings: a decision is a record, and the caregiver makes any
 * change themselves. No BLM, crisis or rule-effectiveness module reads reviews.
 */
import type { Express, Request, Response } from "express";
import {
  reviewDecisionBodySchema,
  reviewRequestBodySchema,
  therapistReviewBodySchema,
  therapistReviewListSchema,
  therapistReviewSchema,
} from "@shared/behavior/therapistReviewContract";
import type { TherapistReviewRow } from "@shared/schema";
import { storage as defaultStorage } from "../storage";
import type { IStorage } from "../storage/types";
import { assertTherapistAccessToChild, requireCaregiver, requireTherapist } from "../phase4Middleware";
import { assertOwnsChild } from "../security/authMiddleware";
import { behaviorAbcWriteLimit, behaviorReadRateLimit } from "../security/rateLimit";
import { requireAuth } from "./httpContext";
import { planItemRefusal } from "./planItemCheck";
import { logger } from "../log";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const toWireReview = (row: TherapistReviewRow) =>
  therapistReviewSchema.parse({
    id: row.id,
    childId: row.childId,
    openedBy: row.openedBy,
    status: row.status,
    interventionId: row.interventionId,
    carePlanItemId: row.carePlanItemId,
    finding: row.finding,
    note: row.note,
    reviewedAt: iso(row.reviewedAt),
    decision: row.decision,
    decidedAt: iso(row.decidedAt),
    createdAt: row.createdAt.toISOString(),
  });

const positiveInt = (value: unknown): number | null => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

async function caregiverOwns(storage: IStorage, req: Request, res: Response, childId: number): Promise<boolean> {
  const child = await storage.getChildProfile(childId);
  if (!child) {
    res.status(404).json({ message: "Child not found" });
    return false;
  }
  return assertOwnsChild(req.sessionUser!.id, child.userId, res);
}

/** Wraps a handler so an unexpected error is logged with its route and answered 500. */
function guarded(label: string, handler: (req: Request, res: Response) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    try {
      await handler(req, res);
    } catch (err) {
      logger.error({ err, label }, "[reviews] request failed");
      if (!res.headersSent) res.status(500).json({ message: "Internal Server Error" });
    }
  };
}

function registerCaregiverReviewRoutes(app: Express, storage: IStorage): void {
  app.post("/api/behavior/reviews/requests", behaviorAbcWriteLimit, guarded("request", async (req, res) => {
    if (!requireAuth(req, res) || !requireCaregiver(req, res)) return;
    const parsed = reviewRequestBodySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid body" });
    const { childId, interventionId, carePlanItemId } = parsed.data;
    if (!(await caregiverOwns(storage, req, res, childId))) return;
    const refusal = await planItemRefusal(storage, childId, carePlanItemId, interventionId);
    if (refusal) return res.status(refusal.status).json({ message: refusal.message });

    const findOpen = async () =>
      (await storage.listTherapistReviews(childId)).find(
        (r) => r.status === "requested" && r.interventionId === (interventionId ?? null) && r.carePlanItemId === (carePlanItemId ?? null),
      );
    const open = await findOpen();
    if (open) return res.status(200).json(toWireReview(open));
    const row = await storage
      .insertTherapistReview({
      childId,
      openedBy: "caregiver",
      status: "requested",
      interventionId: interventionId ?? null,
      carePlanItemId: carePlanItemId ?? null,
      therapistId: null,
      finding: null,
      note: null,
      reviewedAt: null,
      decision: null,
      decidedAt: null,
      })
      .catch(async (err: unknown) => {
        // A request made at the same moment won the one-open-request index (migration 088): return that one.
        const raced = await findOpen();
        if (raced) return { raced };
        throw err;
      });
    if ("raced" in row) return res.status(200).json(toWireReview(row.raced as TherapistReviewRow));
    return res.status(201).json(toWireReview(row));
  }));

  app.get("/api/behavior/reviews", behaviorReadRateLimit, guarded("caregiver list", async (req, res) => {
    if (!requireAuth(req, res) || !requireCaregiver(req, res)) return;
    const childId = positiveInt(req.query.childId);
    if (childId === null) return res.status(400).json({ message: "childId is required" });
    if (!(await caregiverOwns(storage, req, res, childId))) return;
    const rows = await storage.listTherapistReviews(childId);
    return res.json(therapistReviewListSchema.parse({ reviews: rows.map(toWireReview) }));
  }));

  app.post("/api/behavior/reviews/:id/decision", behaviorAbcWriteLimit, guarded("decision", async (req, res) => {
    if (!requireAuth(req, res) || !requireCaregiver(req, res)) return;
    const id = positiveInt(req.params.id);
    const parsed = reviewDecisionBodySchema.safeParse(req.body);
    if (id === null || !parsed.success) return res.status(400).json({ message: "Invalid decision" });
    const review = await storage.getTherapistReview(id);
    if (!review) return res.status(404).json({ message: "Review not found" });
    if (!(await caregiverOwns(storage, req, res, review.childId))) return;
    const updated = await storage.updateTherapistReviewIf(id, "reviewed", { decision: parsed.data.decision, decidedAt: new Date() });
    if (!updated) return res.status(409).json({ message: "Your therapist hasn't reviewed this yet" });
    return res.json(toWireReview(updated));
  }));
}

function registerTherapistSideRoutes(app: Express, storage: IStorage): void {
  app.get("/api/therapist/children/:childId/reviews", behaviorReadRateLimit, guarded("therapist list", async (req, res) => {
    if (!requireAuth(req, res) || !requireTherapist(req, res)) return;
    const childId = positiveInt(req.params.childId);
    if (childId === null) return res.status(400).json({ message: "Invalid child" });
    if (!(await assertTherapistAccessToChild(req.sessionUser.id, childId, storage, res, req))) return;
    const rows = await storage.listTherapistReviews(childId);
    return res.json(therapistReviewListSchema.parse({ reviews: rows.map(toWireReview) }));
  }));

  app.post("/api/therapist/children/:childId/reviews", behaviorAbcWriteLimit, guarded("review", async (req, res) => {
    if (!requireAuth(req, res) || !requireTherapist(req, res)) return;
    const childId = positiveInt(req.params.childId);
    if (childId === null) return res.status(400).json({ message: "Invalid child" });
    if (!(await assertTherapistAccessToChild(req.sessionUser.id, childId, storage, res, req))) return;
    const parsed = therapistReviewBodySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid body" });
    const { requestId, interventionId, carePlanItemId, finding, note } = parsed.data;
    const refusal = await planItemRefusal(storage, childId, carePlanItemId, interventionId);
    if (refusal) return res.status(refusal.status).json({ message: refusal.message });
    const review = { status: "reviewed" as const, finding, note: note ?? null, therapistId: req.sessionUser.id, reviewedAt: new Date() };

    if (requestId !== undefined) {
      const request = await storage.getTherapistReview(requestId);
      if (!request || request.childId !== childId) return res.status(404).json({ message: "Request not found" });
      // The request's own idea stands unless the therapist names one.
      const target = interventionId !== undefined ? { interventionId, carePlanItemId: carePlanItemId ?? null } : {};
      const updated = await storage.updateTherapistReviewIf(requestId, "requested", { ...review, ...target });
      if (!updated) return res.status(409).json({ message: "This request has already been answered" });
      return res.json(toWireReview(updated));
    }
    const row = await storage.insertTherapistReview({
      childId,
      openedBy: "therapist",
      interventionId: interventionId ?? null,
      carePlanItemId: carePlanItemId ?? null,
      decision: null,
      decidedAt: null,
      ...review,
    });
    return res.status(201).json(toWireReview(row));
  }));
}

export function registerTherapistReviewRoutes(app: Express, storage: IStorage = defaultStorage): void {
  registerCaregiverReviewRoutes(app, storage);
  registerTherapistSideRoutes(app, storage);
}
