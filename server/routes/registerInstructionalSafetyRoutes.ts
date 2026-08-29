import type { Express } from "express";
import { z } from "zod";
import { api } from "@shared/routes";
import { storage } from "../storage";
import { assertOwnsChild } from "../security/authMiddleware";
import { requireAuth, resolveRequestedChildId } from "./httpContext";
import { recordInstructionalDecisionMetrics, recordInstructionalReviewOpen } from "../observability/metrics";
import { proposeTransition } from "@shared/instructional-safety/masteryPolicy";
import { evaluate } from "@shared/instructional-safety/evaluate";
import type { InstructionalCandidate } from "@shared/instructional-safety/candidate";
import { commit } from "@shared/instructional-safety/commit";
import { readInstructionalSafetyFlags } from "../storage/instructionalSafetyFlags";
import { instructionalReviewQueueKindSchema } from "@shared/instructional-safety";

function serializeDecisionRow(row: { id: number; childId: number; decision: unknown; createdAt: Date | string }) {
  return {
    ...row,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
  };
}

export function registerInstructionalSafetyRoutes(app: Express): void {
  app.get(api.instructional.decisions.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.instructional.decisions.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
    const rows = await storage.listInstructionalDecisions(childId, {
      limit: parsed?.success ? parsed.data?.limit : 50,
    });
    res.json(rows.map(serializeDecisionRow));
  });

  app.get(api.instructional.reviewQueue.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.instructional.reviewQueue.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
    const rows = await storage.listInstructionalReviewQueue(childId);
    res.json(rows);
  });

  app.post("/api/instructional/review-queue/:id/decide", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ message: "Invalid review queue id" });
    }
    const input = api.instructional.decideReview.input.parse(req.body);
    const existing = await storage.getInstructionalReviewQueueItem(id);
    if (!existing) return res.status(404).json({ message: "Review item not found" });
    const childProfile = await storage.getChildProfile(existing.childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
    const updated = await storage.decideInstructionalReviewQueueItem({
      id,
      status: input.status,
      decidedBy: String(req.sessionUser.id),
      note: input.note,
    });
    if (input.status === "approved" && existing.kind === "functional_support_plan") {
      const planId = (existing.payload as { planId?: unknown } | null)?.planId;
      const plan = typeof planId === "string" ? await storage.getFunctionalSupportPlan(planId) : undefined;
      if (plan && plan.childId === existing.childId) {
        const reviewer = String(req.sessionUser.id);
        await storage.upsertFunctionalSupportPlan({
          id: plan.id,
          childId: plan.childId,
          context: plan.context,
          label: plan.label,
          selectedBy: plan.selectedBy,
          reviewedBy: plan.reviewedBy.includes(reviewer) ? plan.reviewedBy : [...plan.reviewedBy, reviewer],
          reviewedAt: new Date(),
          nextReviewAt: plan.nextReviewAt,
          approvedResponses: plan.approvedResponses,
          preventionSupports: plan.preventionSupports,
          partnerNotes: plan.partnerNotes,
          safetyNotes: plan.safetyNotes,
          established: true,
        });
      }
    }
    if (input.status === "approved" && existing.kind === "goal_change") {
      const snapshot = await storage.getLatestAdaptiveStateSnapshot(existing.childId);
      const candidate: InstructionalCandidate = {
        source: "adaptive_policy",
        actionId: "proposeTransition",
        strategyId: "generalization_probe",
        payload: existing.payload,
      };
      const decision = evaluate(candidate, {
        childId: existing.childId,
        flags: readInstructionalSafetyFlags(),
        choiceLimitCap: snapshot?.state.supports.choiceLimitCap ?? Math.max(1, 5 - (childProfile.complexityLevel ?? 1)),
        learnerOptIn: childProfile.instructionalPilotOptIn ?? false,
      });
      await commit(
        { ...decision, eligible: true, requiresHumanReview: false, reason: "approved" },
        {
          childId: existing.childId,
          storage,
          reviewQueueApproved: true,
          onCommitted: recordInstructionalDecisionMetrics,
        },
      );
    }
    res.json(updated);
  });

  app.post(api.instructional.candidates.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.instructional.candidates.input.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
    }
    if (parsed.data.candidate.source === "ml") {
      return res.status(400).json({ message: "ML candidates are not accepted" });
    }
    const childId = await resolveRequestedChildId(req, parsed.data.childId);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
    const snapshot = await storage.getLatestAdaptiveStateSnapshot(childId);
    const payload =
      parsed.data.candidate.payload && typeof parsed.data.candidate.payload === "object"
        ? { ...(parsed.data.candidate.payload as Record<string, unknown>), outcome: parsed.data.outcome }
        : { outcome: parsed.data.outcome };
    const decision = evaluate(
      { ...parsed.data.candidate, payload },
      {
        childId,
        flags: readInstructionalSafetyFlags(),
        choiceLimitCap: snapshot?.state.supports.choiceLimitCap ?? Math.max(1, 5 - (childProfile.complexityLevel ?? 1)),
        learnerOptIn: childProfile.instructionalPilotOptIn ?? false,
      },
    );
    const committed = await commit(decision, {
      childId,
      storage,
      onCommitted: recordInstructionalDecisionMetrics,
    });
    res.status(201).json(committed);
  });

  app.post("/api/instructional/review-queue", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const body = z
      .object({
        childId: z.number().int().positive().optional(),
        kind: instructionalReviewQueueKindSchema,
        payload: z.record(z.unknown()),
      })
      .parse(req.body);
    const childId = await resolveRequestedChildId(req, body.childId);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
    const proposal =
      body.kind === "goal_change" &&
      typeof body.payload.currentPhase === "string" &&
      typeof body.payload.proposedPhase === "string"
        ? proposeTransition({
            currentPhase: body.payload.currentPhase as never,
            proposedPhase: body.payload.proposedPhase as never,
          })
        : null;
    const row = await storage.insertInstructionalReviewQueueItem({
      childId,
      kind: body.kind,
      payload: proposal ? { ...body.payload, ...proposal, writesSkillTarget: false } : body.payload,
    });
    recordInstructionalReviewOpen();
    res.status(201).json(row);
  });
}
