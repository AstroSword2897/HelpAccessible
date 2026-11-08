import { randomUUID } from "node:crypto";
import type { Express, Request, Response } from "express";
import { api } from "@shared/routes";
import {
  HELP_ME_SAY_MORE_EVENT_PREFIX,
  SafetyPolicyViolation,
  assertNoBannedPlayCommFields,
  isFunctionalSupportContext,
  isRepairActionId,
  messageHasChildConfirmedSegment,
  selectFunctionalSupportContext,
} from "@shared/learn-and-play/play-comm";
import { AAC_SHADOW_MAX_SLOTS, rankAacShadowSlots } from "../play-comm/shadowRank";
import { buildHelpMeSayMoreSuggestions } from "../play-comm/expansions";
import { maybeEnqueuePlayCommTriage } from "../play-comm/reviewTriage";
import type { CommunicationMessageRow, FunctionalSupportPlanRow } from "@shared/schema";
import { storage } from "../storage";
import { loadPlaytimeSettings } from "../playtime/loadPlaytimeSettings";
import { assertOwnsChild } from "../security/authMiddleware";
import { assertPlaytimeEnabled } from "../security/childAccess";
import { assertTherapistAccessToChild } from "../phase4Middleware";
import { isLearnAndPlayEnabled } from "../learnAndPlayEnabled";
import { requireAuth } from "./httpContext";
import {
  AAC_ALWAYS_AVAILABLE_MODALITY,
} from "@shared/learn-and-play/playtimeSettings";
import type { MessageSegment } from "@shared/learn-and-play/play-comm/types";

type PlayCommWriteKind = "compose" | "child_event" | "partner" | "plans" | "read";

const THERAPIST_WRITE_KINDS = new Set<PlayCommWriteKind>(["partner", "plans", "read"]);

function rejectBanned(payload: unknown, res: Response, label: string): boolean {
  try {
    assertNoBannedPlayCommFields(payload, label);
    return false;
  } catch (err) {
    if (err instanceof SafetyPolicyViolation) {
      res.status(400).json({ message: err.message, code: err.code });
      return true;
    }
    throw err;
  }
}

function httpStatusFromError(err: unknown): number | null {
  if (err && typeof err === "object" && "status" in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number" && status >= 400 && status < 600) return status;
  }
  return null;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function serializeMessage(row: CommunicationMessageRow) {
  return {
    id: row.id,
    childId: String(row.childId),
    sessionId: row.sessionId,
    deviceId: row.deviceId,
    segments: row.segments,
    childConfirmed: row.childConfirmed,
    outputMode: row.outputMode,
    createdAt: toIso(row.createdAt),
    status: row.status,
  };
}

function serializePlan(row: FunctionalSupportPlanRow) {
  return {
    id: row.id,
    childId: String(row.childId),
    context: row.context,
    label: row.label,
    selectedBy: row.selectedBy,
    reviewedBy: row.reviewedBy ?? [],
    reviewedAt: toIso(row.reviewedAt),
    nextReviewAt: toIso(row.nextReviewAt),
    approvedResponses: row.approvedResponses,
    preventionSupports: row.preventionSupports ?? [],
    partnerNotes: row.partnerNotes ?? undefined,
    safetyNotes: row.safetyNotes ?? undefined,
    established: row.established,
  };
}

/**
 * AAC (aac_symbol) is exempted from this check — a caregiver-supplied allowlist can never make
 * AAC unreachable (AU-PLAY-02), enforced here in addition to the schema-level refine.
 */
async function assertAllowedModalities(
  childId: number,
  segments: Pick<MessageSegment, "modality">[],
  res: Response,
): Promise<boolean> {
  const settings = await loadPlaytimeSettings(childId);
  const disallowed = segments.find(
    (s) => s.modality !== AAC_ALWAYS_AVAILABLE_MODALITY && !settings.allowedCommunicationModalities.includes(s.modality),
  );
  if (disallowed) {
    res.status(400).json({
      message: `The "${disallowed.modality}" communication mode is disabled for this child.`,
    });
    return false;
  }
  return true;
}

function parsePathChildId(raw: string): number | null {
  const childId = Number(raw);
  if (!Number.isInteger(childId) || childId <= 0) return null;
  return childId;
}

function parseContextTags(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 32);
}

async function assertPlayCommChildAccess(
  req: Request,
  res: Response,
  childId: number,
  writeKind: PlayCommWriteKind,
): Promise<boolean> {
  const childProfile = await storage.getChildProfile(childId);
  if (!childProfile) {
    res.status(404).json({ message: "Profile not found" });
    return false;
  }
  const role = req.sessionUser!.role ?? "caregiver";
  let ok: boolean;
  if (role === "therapist") {
    if (!THERAPIST_WRITE_KINDS.has(writeKind)) {
      res.status(403).json({
        message: "Therapists may only record partner responses and review support plans.",
      });
      return false;
    }
    ok = await assertTherapistAccessToChild(req.sessionUser!.id, childId, storage, res, req);
  } else {
    ok = assertOwnsChild(req.sessionUser!.id, childProfile.userId, res);
  }
  if (!ok) return false;
  return assertPlaytimeEnabled(childProfile, res);
}

export function registerPlayCommRoutes(app: Express): void {
  if (!isLearnAndPlayEnabled()) {
    app.use("/api/play-comm", (_req, res) => {
      res.status(404).json({
        error: { code: "FEATURE_DISABLED", message: "Learn & Play is not enabled" },
      });
    });
    return;
  }

  app.post(api.playComm.draft.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (rejectBanned(req.body, res, "play-comm draft")) return;
    const parsed = api.playComm.draft.input.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid draft" });
    }
    try {
      if (!(await assertPlayCommChildAccess(req, res, parsed.data.childId, "compose"))) return;
      if (!(await assertAllowedModalities(parsed.data.childId, parsed.data.segments, res))) return;
      const childConfirmed = messageHasChildConfirmedSegment(parsed.data.segments);
      const row = await storage.upsertPlayCommDraft({
        id: parsed.data.id ?? randomUUID(),
        childId: parsed.data.childId,
        sessionId: parsed.data.sessionId,
        deviceId: parsed.data.deviceId,
        segments: parsed.data.segments,
        outputMode: parsed.data.outputMode,
        childConfirmed,
      });
      res.status(parsed.data.id ? 200 : 201).json(serializeMessage(row));
    } catch (err) {
      const status = httpStatusFromError(err);
      if (status) return res.status(status).json({ message: err instanceof Error ? err.message : "Conflict" });
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.playComm.send.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    // Banned-field check first so a payload that is both extra-key and banned
    // returns SafetyPolicyViolation, not a Zod unexpected-key message.
    if (rejectBanned(req.body ?? {}, res, "play-comm send")) return;
    const parsed = api.playComm.send.input.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid send" });
    }
    const id = String(req.params.id ?? "");
    if (!id) return res.status(400).json({ message: "Invalid message id" });
    try {
      const existing = await storage.getPlayCommMessage(id);
      if (!existing) return res.status(404).json({ message: "Message not found" });
      if (!(await assertPlayCommChildAccess(req, res, existing.childId, "compose"))) return;
      if (existing.status === "sent") {
        return res.status(409).json({ message: "Message already sent" });
      }
      if (!messageHasChildConfirmedSegment(existing.segments)) {
        return res.status(409).json({
          code: "SEND_REQUIRES_CHILD_CONFIRMATION",
          message: "Send requires at least one child-authored confirmed segment",
        });
      }
      const sent = await storage.sendPlayCommMessage(id);
      if (!sent) return res.status(409).json({ message: "Message already sent" });
      res.json(serializeMessage(sent));
    } catch (err) {
      const status = httpStatusFromError(err);
      if (status) return res.status(status).json({ message: err instanceof Error ? err.message : "Conflict" });
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.delete(api.playComm.discardDraft.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const id = String(req.params.id ?? "");
    if (!id) return res.status(400).json({ message: "Invalid message id" });
    try {
      const existing = await storage.getPlayCommMessage(id);
      if (!existing) return res.status(404).json({ message: "Message not found" });
      if (!(await assertPlayCommChildAccess(req, res, existing.childId, "compose"))) return;
      if (existing.status === "sent") {
        return res.status(409).json({ message: "Sent messages cannot be discarded" });
      }
      await storage.deletePlayCommDraft(id);
      res.status(204).end();
    } catch (err) {
      const status = httpStatusFromError(err);
      if (status) return res.status(status).json({ message: err instanceof Error ? err.message : "Conflict" });
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.playComm.aacShadow.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.playComm.aacShadow.query.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    try {
      if (!(await assertPlayCommChildAccess(req, res, parsed.data.childId, "read"))) return;
      const symbols = rankAacShadowSlots({
        contextTagIds: parseContextTags(parsed.data.context),
      });
      res.json({
        childId: parsed.data.childId,
        maxSlots: AAC_SHADOW_MAX_SLOTS,
        symbols,
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.playComm.aacExpansions.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.playComm.aacExpansions.query.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    try {
      if (!(await assertPlayCommChildAccess(req, res, parsed.data.childId, "read"))) return;
      const context = parsed.data.context?.trim();
      let plan: { approvedResponses: FunctionalSupportPlanRow["approvedResponses"] } | undefined;
      if (context && isFunctionalSupportContext(context)) {
        const plans = await storage.listFunctionalSupportPlans(parsed.data.childId);
        const match = plans.find((item) => item.context === context && item.established);
        if (match) plan = { approvedResponses: match.approvedResponses };
      }
      const suggestions = buildHelpMeSayMoreSuggestions({
        segmentText: parsed.data.seg ?? "",
        activeSupportContext: context,
        plan,
      });
      res.json({
        eventType: HELP_ME_SAY_MORE_EVENT_PREFIX,
        childId: parsed.data.childId,
        suggestions,
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.playComm.repairEvent.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (rejectBanned(req.body, res, "repair_events")) return;
    const parsed = api.playComm.repairEvent.input.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid event" });
    }
    const childId = Number(parsed.data.childId);
    if (!Number.isInteger(childId) || childId <= 0) {
      return res.status(400).json({ message: "Invalid childId" });
    }
    if (!isRepairActionId(parsed.data.actionId)) {
      return res.status(400).json({ message: "Unknown repair action" });
    }
    try {
      if (!(await assertPlayCommChildAccess(req, res, childId, "child_event"))) return;
      const row = await storage.insertRepairEvent({
        actionId: parsed.data.actionId,
        childId,
        sessionId: parsed.data.sessionId,
        priorMessageId: parsed.data.priorMessageId,
        newSegmentId: parsed.data.newSegmentId,
        occurredAt: new Date(parsed.data.timestamp),
      });
      await maybeEnqueuePlayCommTriage(storage, {
        childId,
        contextId: "",
        actionOrResponseId: parsed.data.actionId,
        source: "repair",
      });
      res.status(201).json({
        id: String(row.id),
        accepted: 1 as const,
        eventType: parsed.data.eventType,
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.playComm.functionalSupportEvent.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (rejectBanned(req.body, res, "functional_support_events")) return;
    const parsed = api.playComm.functionalSupportEvent.input.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid event" });
    }
    const childId = Number(parsed.data.childId);
    if (!Number.isInteger(childId) || childId <= 0) {
      return res.status(400).json({ message: "Invalid childId" });
    }
    try {
      if (!(await assertPlayCommChildAccess(req, res, childId, "child_event"))) return;
      const row = await storage.insertFunctionalSupportEvent({
        childId,
        sessionId: parsed.data.sessionId,
        contextId: parsed.data.contextId,
        responseId: parsed.data.responseId,
        modality: parsed.data.modality,
        initiatedBy: parsed.data.initiatedBy,
        occurredAt: new Date(parsed.data.timestamp),
      });
      await maybeEnqueuePlayCommTriage(storage, {
        childId,
        contextId: parsed.data.contextId ?? "",
        actionOrResponseId: parsed.data.responseId,
        source: "functional_support",
      });
      res.status(201).json({
        id: String(row.id),
        accepted: 1 as const,
        eventType: parsed.data.eventType,
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.playComm.listFunctionalSupportEvents.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.playComm.listFunctionalSupportEvents.query.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    try {
      if (!(await assertPlayCommChildAccess(req, res, parsed.data.childId, "read"))) return;
      const limit = parsed.data.limit ?? 20;
      const rows = await storage.listFunctionalSupportEvents(parsed.data.childId);
      res.json({
        childId: parsed.data.childId,
        events: rows.slice(0, limit).map((row) => ({
          id: String(row.id),
          childId: row.childId,
          sessionId: row.sessionId,
          contextId: row.contextId ?? null,
          responseId: row.responseId,
          modality: row.modality,
          initiatedBy: row.initiatedBy,
          occurredAt: toIso(row.occurredAt),
        })),
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.playComm.partnerResponseEvent.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (rejectBanned(req.body, res, "partner_response_events")) return;
    const parsed = api.playComm.partnerResponseEvent.input.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid event" });
    }
    const supportEventId = Number(parsed.data.functionalSupportEventId);
    if (!Number.isInteger(supportEventId) || supportEventId <= 0) {
      return res.status(400).json({ message: "Invalid functionalSupportEventId" });
    }
    try {
      const supportEvent = await storage.getFunctionalSupportEvent(supportEventId);
      if (!supportEvent) return res.status(404).json({ message: "Functional support event not found" });
      if (!(await assertPlayCommChildAccess(req, res, supportEvent.childId, "partner"))) return;
      const row = await storage.insertPartnerResponseEvent({
        functionalSupportEventId: supportEventId,
        actionId: parsed.data.actionId,
        recordedBy: parsed.data.recordedBy,
        occurredAt: new Date(parsed.data.timestamp),
      });
      res.status(201).json({
        id: String(row.id),
        accepted: 1 as const,
        eventType: parsed.data.eventType,
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.playComm.listSupportPlans.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const childId = parsePathChildId(String(req.params.childId ?? ""));
    if (childId == null) return res.status(400).json({ message: "Invalid childId" });
    try {
      if (!(await assertPlayCommChildAccess(req, res, childId, "read"))) return;
      const plans = await storage.listFunctionalSupportPlans(childId);
      res.json({
        childId,
        plans: plans.map(serializePlan),
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.playComm.writeSupportPlan.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (rejectBanned(req.body, res, "functional_support_plans")) return;
    const parsed = api.playComm.writeSupportPlan.input.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid plan" });
    }
    try {
      selectFunctionalSupportContext(parsed.data.selection);
      const childId = Number(parsed.data.plan.childId);
      if (!Number.isInteger(childId) || childId <= 0) {
        return res.status(400).json({ message: "Invalid childId" });
      }
      if (!(await assertPlayCommChildAccess(req, res, childId, "plans"))) return;
      const planId = parsed.data.plan.id ?? randomUUID();
      const existingPlan = parsed.data.plan.id
        ? await storage.getFunctionalSupportPlan(parsed.data.plan.id)
        : undefined;
      // Establishment is never client-asserted: a written plan is unestablished
      // until the instructional review queue approves it. Editing an established
      // plan sends it back for review.
      const row = await storage.upsertFunctionalSupportPlan({
        id: planId,
        childId,
        context: parsed.data.plan.context,
        label: parsed.data.plan.label,
        selectedBy: parsed.data.plan.selectedBy,
        reviewedBy: existingPlan?.reviewedBy ?? [],
        reviewedAt: new Date(parsed.data.plan.reviewedAt),
        nextReviewAt: new Date(parsed.data.plan.nextReviewAt),
        approvedResponses: parsed.data.plan.approvedResponses,
        preventionSupports: parsed.data.plan.preventionSupports,
        partnerNotes: parsed.data.plan.partnerNotes,
        safetyNotes: parsed.data.plan.safetyNotes,
        established: false,
      });
      await storage.insertInstructionalReviewQueueItem({
        childId,
        kind: "functional_support_plan",
        payload: {
          planId: row.id,
          context: row.context,
          label: row.label,
          selection: parsed.data.selection,
          whatHappened: `A functional support plan was proposed for ${row.context}.`,
          proposed: `Review and approve the plan "${row.label}".`,
          why: "Plans become active for the child only after an explicit team review.",
          evidenceTier: "team_proposal",
          source: "support_plan_write",
        },
      });
      res.status(201).json({
        plan: serializePlan(row),
        reviewQueued: true,
      });
    } catch (err) {
      if (err instanceof SafetyPolicyViolation) {
        return res.status(400).json({ message: err.message, code: err.code });
      }
      const status = httpStatusFromError(err);
      if (status) return res.status(status).json({ message: err instanceof Error ? err.message : "Conflict" });
      res.status(500).json({ message: "Internal Server Error" });
    }
  });
}
