import { isSyntheticEmail } from "@shared/synthetics/email";
import type { Express, Request, Response } from "express";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { IStorage } from "./storage";
import { hashPassword } from "./auth";
import { generateInviteToken, verifyInviteToken } from "./therapistAuth";
import {
  requireCaregiver,
  requireTherapist,
  assertTherapistAccessToChild,
  sessionRole,
} from "./phase4Middleware";
import { assertOwnsChild } from "./security/authMiddleware";
import { assertChildAccess } from "./security/childAccess";
import { assertChildModeChild } from "./security/childModeGate";
import { authRateLimit } from "./security/rateLimit";
import {
  acceptInviteBodySchema,
  acceptInviteResponseSchema,
  acknowledgeBodySchema,
  crisisDeliverySummarySchema,
  crisisEventListResponseSchema,
  crisisHealthResponseSchema,
  crisisTransitionResponseSchema,
  escalateBodySchema,
  resolveBodySchema,
  sendInviteBodySchema,
  sendInviteResponseSchema,
  sosBodySchema,
  therapistChildrenResponseSchema,
  therapistInviteListItemSchema,
  therapistExportResponseSchema,
  therapistSummaryResponseSchema,
  VERSION_CRISIS,
  VERSION_INVITE,
  VERSION_THERAPIST_SUMMARY,
} from "@shared/behavior/phase4Schemas";
import { crisisEventDescription, crisisEventTitle } from "@shared/behavior/crisisCopy";
import type { CrisisEvent, CrisisStatus, CrisisTriggerType } from "@shared/schema";
import { deliverCrisisAlert } from "./crisisAlerts";
import { getAppUrl } from "./appUrl";
import { shouldUseSecureCookies } from "./security/cookieSecure";
import { CRISIS_BEHAVIOR_TUNING, evaluateCrisisTriggers, runCrisisEvaluationForChild } from "./crisisEngine";
import { claimHumanAlertSlot, suppressionHoursAfterResolve } from "./crisisHumanSignal";
import { sendTherapistInviteEmail } from "./crisisEmail";
import { loadBehaviorRecommendations, loadBehaviorEventsForWindow } from "./behaviorPhase3";
import { computeAdherence7d, computeFrequencyTrend } from "@shared/behavior/outcomes";
import { INTERVENTION_CATALOG } from "@shared/behavior/interventionCatalog";
import { getRuntimeSessionStore } from "./sessionStore";
import { childSafetySignalBodySchema, getAacHotspot, isSafetyHotspot } from "@shared/communicationBoards";
import { logger } from "./log";
import { addDays, toISODate } from "@shared/behavior/primitives";

type AuthReq = Request & { sessionUser: { id: number; email: string; name: string; role?: string } };

function apiErr(res: Response, status: number, code: string, message: string, extra?: Record<string, unknown>) {
  res.status(status).json({ error: { code, message, ...extra } });
}

function requireAuth(req: Request, res: Response): req is AuthReq {
  if (!req.sessionUser) {
    res.status(401).json({ message: "Not signed in" });
    return false;
  }
  return true as boolean;
}

function serializeCrisisEvent(
  event: CrisisEvent,
  deliverySummary?: z.infer<typeof crisisDeliverySummarySchema>,
) {
  const payload = (event.triggerPayload ?? {}) as Record<string, unknown>;
  return {
    id: event.id,
    childId: event.childId,
    triggerType: event.triggerType,
    severity: event.severity,
    status: event.status,
    triggerPayload: payload,
    firedAt: new Date(event.firedAt as Date).toISOString(),
    acknowledgedAt: event.acknowledgedAt ? new Date(event.acknowledgedAt as Date).toISOString() : null,
    escalatedAt: event.escalatedAt ? new Date(event.escalatedAt as Date).toISOString() : null,
    resolvedAt: event.resolvedAt ? new Date(event.resolvedAt as Date).toISOString() : null,
    resolutionNote: event.resolutionNote ?? null,
    title: crisisEventTitle(event.triggerType, event.severity),
    description: crisisEventDescription(event.triggerType, payload),
    ...(deliverySummary ? { deliverySummary } : {}),
  };
}

async function buildDeliverySummary(
  storage: IStorage,
  crisisEventId: number,
  recipientId: number,
  recipientEmail: string | null | undefined,
): Promise<z.infer<typeof crisisDeliverySummarySchema>> {
  const rows = await storage.listCrisisAlertDeliveriesForRecipient(crisisEventId, recipientId);
  const inApp = rows.find((r) => r.channel === "in_app");
  const email = rows.find((r) => r.channel === "email");
  const hasEmail = Boolean(recipientEmail?.trim());
  return {
    inApp: inApp?.status === "delivered" ? "delivered" : "pending",
    // No email row means none was queued (a synthetic household): "not_sent", never "pending" (sending…).
    email: !hasEmail ? "not_configured" : email ? email.status : "not_sent",
  };
}

const VALID_TRANSITIONS: Record<CrisisStatus, CrisisStatus[]> = {
  // D-3: "Get help" is offered on an open alert (CRISIS_BANNER_V1 table); escalating also records the acknowledgement.
  open: ["acknowledged", "escalated", "resolved"],
  acknowledged: ["escalated", "resolved"],
  escalated: ["resolved"],
  resolved: [],
};

const SEVERITY_RANK: Record<string, number> = { critical: 0, urgent: 1, warning: 2 };
const PERSON_RAISED = new Set(["caregiver_sos", "child_safety_signal"]);

/**
 * D-4 (crisis audit F2): the banner leads with the first open alert, so the most important comes first: by severity,
 * then raised by a person (an SOS or the child's safety tile) before engine alerts, then newest. A newer warning can
 * never hide an older critical alert.
 */
function byCrisisImportance(a: CrisisEvent, b: CrisisEvent): number {
  return (
    (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9) ||
    Number(PERSON_RAISED.has(b.triggerType)) - Number(PERSON_RAISED.has(a.triggerType)) ||
    new Date(b.firedAt as Date).getTime() - new Date(a.firedAt as Date).getTime()
  );
}

async function buildTherapistSummary(storage: IStorage, therapistId: number, childId: number) {
  const link = await storage.getTherapistChildLink(therapistId, childId);
  if (!link || link.status !== "active") return null;

  const child = await storage.getChildProfile(childId);
  if (!child) return null;

  const recs = await loadBehaviorRecommendations(storage, childId, 28);
  const carePlanItems = await storage.listCarePlanItems(childId);
  const completions = await storage.getCompletionsSince(childId, addDays(new Date(), -28));
  const { behaviorEvents: abcEvents } = await loadBehaviorEventsForWindow(storage, childId, 28);
  const assessment = await storage.getLatestSkillAssessment(childId);
  const crises = await storage.listCrisisEventsForChild(childId);

  const adherence = computeAdherence7d(
    completions.map((c) => ({
      interventionId: c.interventionId as any,
      completedAt: new Date(c.completedAt as Date),
    })),
    recs.recommendations,
  );

  const frequencyTrend = computeFrequencyTrend(
    abcEvents.map((e) => ({
      occurredAt: new Date(e.occurredAt as Date),
      severity: e.severity as "low" | "medium" | "high",
    })),
    new Date(),
    4,
  );

  const snapshots = await storage.listOutcomeSnapshots(childId, 20);
  const patternFirstSeen = new Map<string, string | null>();
  for (const p of recs.patterns) {
    const snap = snapshots.find((s) => (s.patternIds ?? []).includes(p.patternId));
    patternFirstSeen.set(p.patternId, snap ? new Date(snap.snapshotAt as Date).toISOString() : null);
  }

  return therapistSummaryResponseSchema.parse({
    schemaVersion: VERSION_THERAPIST_SUMMARY,
    childId,
    computedAt: new Date().toISOString(),
    accessGrantedAt: new Date(link.grantedAt as Date).toISOString(),
    accessExpiresAt: link.expiresAt ? new Date(link.expiresAt as Date).toISOString() : null,
    childProfile: {
      displayName: child.name,
      ageMonths: null,
      spectrumProfile: null,
    },
    activePatterns: recs.patterns.map((p) => ({
      patternId: p.patternId,
      severity: p.severity,
      confidence: p.confidence,
      title: p.title,
      summary: p.summary,
      firstSeenAt: patternFirstSeen.get(p.patternId) ?? null,
    })),
    carePlanItems: carePlanItems.map((item) => ({
      id: item.id,
      goalText: item.goalText,
      status: item.status,
      source: item.source ?? "manual",
      interventionId: item.interventionId ?? null,
      appliedAt: item.appliedAt ? new Date(item.appliedAt as Date).toISOString() : null,
      // review_date is a timestamp; the summary contract is a date (YYYY-MM-DD). Passing the Date made the
      // response fail validation (500) for every child with a care plan (found by the therapist synthetic).
      reviewDate: item.reviewDate ? toISODate(new Date(item.reviewDate as Date)) : null,
    })),
    adherence28d: {
      rate: adherence.rate,
      completedCount: adherence.completedCount,
      recommendedCount: adherence.recommendedCount,
      dataQualityNote: adherence.dataQualityNote,
    },
    frequencyTrend: {
      weeks: frequencyTrend.weeks,
      direction: frequencyTrend.direction,
      sufficientData: frequencyTrend.sufficientData,
    },
    openCrisisEvents: crises
      .filter((e) => e.status !== "resolved")
      .map((e) => ({
        id: e.id,
        triggerType: e.triggerType,
        severity: e.severity,
        firedAt: new Date(e.firedAt as Date).toISOString(),
        status: e.status as "open" | "acknowledged" | "escalated",
        title: crisisEventTitle(e.triggerType, e.severity),
        description: crisisEventDescription(e.triggerType, (e.triggerPayload ?? {}) as Record<string, unknown>),
      })),
    latestAssessmentSummary: assessment?.aiSummary ?? null,
  });
}

/**
 * SAF-01: SOS severity from the behaviour pipeline, best-effort. "critical" when an action pattern is present,
 * otherwise "urgent". A pipeline failure falls back to "urgent" so the SOS is still recorded and delivered.
 */
async function sosSeverityBestEffort(storage: IStorage, childId: number): Promise<"critical" | "urgent"> {
  try {
    const recs = await loadBehaviorRecommendations(storage, childId, 28);
    return recs.patterns.some((p) => p.severity === "action") ? "critical" : "urgent";
  } catch (err) {
    logger.warn(
      { event_type: "sos_severity_fallback", childId, err: err instanceof Error ? err.message : String(err) },
      "[sos] behaviour pipeline failed; recording SOS with urgent severity",
    );
    return "urgent";
  }
}

export function registerPhase4Routes(app: Express, storage: IStorage): void {
  const sessionStore = getRuntimeSessionStore();

  // ── Caregiver: invites ─────────────────────────────────────────────────────
  app.post("/api/therapist/invites", authRateLimit, async (req, res) => {
    if (!requireAuth(req, res) || !requireCaregiver(req, res)) return;
    const parsed = sendInviteBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return apiErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid body");
    }

    const child = await storage.getChildProfile(parsed.data.childId);
    if (!child) return apiErr(res, 404, "NOT_FOUND", "Child profile not found.");
    if (!assertOwnsChild(req.sessionUser.id, child.userId, res)) return;
    if (isSyntheticEmail(parsed.data.email) || isSyntheticEmail(req.sessionUser.email)) {
      return apiErr(res, 403, "FORBIDDEN", "Synthetic accounts cannot send or receive therapist invites.");
    }

    const { token, tokenHash } = generateInviteToken();
    const expiresAt = addDays(new Date(), parsed.data.expiresInDays);
    // SEC-2: only the hash is stored; the token travels in the emailed link and nowhere else.
    const invite = await storage.createTherapistInvite({
      tokenHash,
      caregiverId: req.sessionUser.id,
      childId: parsed.data.childId,
      inviteeEmail: parsed.data.email,
      expiresAt,
    });

    const baseUrl = getAppUrl();
    const inviteUrl = `${baseUrl}/dashboard/therapist/accept?token=${token}`;
    sendTherapistInviteEmail({
      to: parsed.data.email,
      childName: child.name,
      caregiverName: req.sessionUser.name,
      inviteUrl,
      expiresAt,
    }).catch((e) => console.error("[therapist/invites] email failed", e));

    res.status(201).json(
      sendInviteResponseSchema.parse({
        schemaVersion: VERSION_INVITE,
        inviteId: invite.id,
        inviteeEmail: invite.inviteeEmail,
        expiresAt: expiresAt.toISOString(),
        status: "pending",
      }),
    );
  });

  app.get("/api/therapist/invites", async (req, res) => {
    if (!requireAuth(req, res) || !requireCaregiver(req, res)) return;
    const childId = req.query.childId ? Number(req.query.childId) : undefined;
    const invites = await storage.listTherapistInvites(req.sessionUser.id, childId);
    // Allowlist serialization: the invite token is a bearer credential and is never returned.
    res.json({ invites: invites.map((i) => therapistInviteListItemSchema.parse(i)) });
  });

  app.delete("/api/therapist/invites/:inviteId", async (req, res) => {
    if (!requireAuth(req, res) || !requireCaregiver(req, res)) return;
    const inviteId = Number(req.params.inviteId);
    const invite = await storage.getTherapistInviteById(inviteId);
    if (!invite || invite.caregiverId !== req.sessionUser.id) {
      return apiErr(res, 403, "FORBIDDEN", "Invite not found.");
    }
    await storage.updateTherapistInvite(inviteId, {
      status: "revoked",
      revokedAt: new Date(),
      revokedBy: req.sessionUser.id,
    });
    const link = await storage.getTherapistChildLink(invite.therapistId ?? 0, invite.childId);
    if (link && link.inviteId === inviteId) {
      await storage.revokeTherapistLink(link.id, req.sessionUser.id);
    }
    res.json({ ok: true });
  });

  app.post("/api/therapist/invites/accept", authRateLimit, async (req, res) => {
    const parsed = acceptInviteBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return apiErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid body");
    }

    const tokenHash = createHash("sha256").update(parsed.data.token).digest("hex");
    const invite = await storage.getTherapistInviteByTokenHash(tokenHash);
    if (!invite || !verifyInviteToken(parsed.data.token, invite.tokenHash)) {
      return apiErr(res, 422, "INVALID_TOKEN", "Invite token is invalid.");
    }
    if (invite.status !== "pending") {
      return apiErr(res, 422, "INVALID_TOKEN", `Invite is ${invite.status}.`);
    }
    if (new Date(invite.expiresAt as Date) < new Date()) {
      await storage.updateTherapistInvite(invite.id, { status: "expired" });
      return apiErr(res, 422, "EXPIRED_TOKEN", "Invite has expired.");
    }

    let therapist = await storage.getUserByEmail(invite.inviteeEmail);
    let mintSession = false;
    if (therapist) {
      if (therapist.role !== "therapist") {
        return apiErr(res, 409, "ROLE_CONFLICT", "This email belongs to a caregiver account.");
      }
      // The invite token alone must never authenticate an existing account: whoever holds the
      // link has to prove they own it by being signed in as that therapist.
      if (req.sessionVerifyUpstreamFailure) {
        return apiErr(res, 503, "AUTH_UNAVAILABLE", "Authentication service temporarily unavailable.");
      }
      if (!req.sessionUser) {
        return apiErr(res, 401, "LOGIN_REQUIRED", "Sign in to your therapist account to accept this invite.");
      }
      if (req.sessionUser.id !== therapist.id) {
        return apiErr(res, 403, "WRONG_ACCOUNT", "This invite was sent to a different account.");
      }
    } else {
      if (!parsed.data.password) {
        return apiErr(res, 400, "VALIDATION_ERROR", "password is required for new accounts.");
      }
      therapist = await storage.createUser({
        email: invite.inviteeEmail,
        passwordHash: await hashPassword(parsed.data.password),
        name: parsed.data.displayName ?? "Therapist",
        role: "therapist",
        displayTitle: parsed.data.displayTitle ?? null,
        organization: parsed.data.organization ?? null,
      } as any);
      mintSession = true;
    }

    const link = await storage.acceptTherapistInvite({
      inviteId: invite.id,
      therapistId: therapist!.id,
      childId: invite.childId,
      caregiverId: invite.caregiverId,
      linkExpiresAt: addDays(new Date(), 365),
    });
    if (!link) {
      return apiErr(res, 422, "INVALID_TOKEN", "Invite is no longer pending.");
    }

    if (mintSession) {
      // Only a brand-new account gets a session from this route; existing therapists are
      // already signed in (checked above).
      const session = await sessionStore.createSession({
        id: therapist!.id,
        email: therapist!.email,
        name: therapist!.name,
        role: "therapist",
      });
      res.cookie(sessionStore.cookieName, session.token, {
        httpOnly: true,
        secure: shouldUseSecureCookies(),
        sameSite: "lax",
        maxAge: sessionStore.defaultMaxAgeMs,
        path: "/",
      });
    }

    res.json(
      acceptInviteResponseSchema.parse({
        schemaVersion: VERSION_INVITE,
        therapistId: therapist!.id,
        childId: invite.childId,
        linkId: link.id,
        grantedAt: new Date(link.grantedAt as Date).toISOString(),
        expiresAt: link.expiresAt ? new Date(link.expiresAt as Date).toISOString() : null,
      }),
    );
  });

  // ── Therapist read-only ────────────────────────────────────────────────────
  app.get("/api/therapist/children", async (req, res) => {
    if (!requireAuth(req, res) || !requireTherapist(req, res)) return;
    const links = await storage.listTherapistChildLinksForTherapist(req.sessionUser.id);
    const children = [];
    for (const link of links.filter((l) => l.status === "active")) {
      const child = await storage.getChildProfile(link.childId);
      if (!child) continue;
      if (link.expiresAt && new Date(link.expiresAt as Date) < new Date()) continue;
      children.push({
        childId: link.childId,
        displayName: child.name,
        grantedAt: new Date(link.grantedAt as Date).toISOString(),
        expiresAt: link.expiresAt ? new Date(link.expiresAt as Date).toISOString() : null,
      });
    }
    res.json(therapistChildrenResponseSchema.parse({ schemaVersion: VERSION_THERAPIST_SUMMARY, children }));
  });

  app.get("/api/therapist/children/:childId/summary", async (req, res) => {
    if (!requireAuth(req, res) || !requireTherapist(req, res)) return;
    const childId = Number(req.params.childId);
    if (!(await assertTherapistAccessToChild(req.sessionUser.id, childId, storage, res, req))) return;
    const summary = await buildTherapistSummary(storage, req.sessionUser.id, childId);
    if (!summary) return apiErr(res, 403, "FORBIDDEN", "Access denied.");
    res.json(summary);
  });

  app.get("/api/therapist/children/:childId/trends", async (req, res) => {
    if (!requireAuth(req, res) || !requireTherapist(req, res)) return;
    const childId = Number(req.params.childId);
    if (!(await assertTherapistAccessToChild(req.sessionUser.id, childId, storage, res, req))) return;
    const summary = await buildTherapistSummary(storage, req.sessionUser.id, childId);
    if (!summary) return apiErr(res, 403, "FORBIDDEN", "Access denied.");
    res.json({
      frequencyTrend: summary.frequencyTrend,
      activePatterns: summary.activePatterns,
    });
  });

  app.get("/api/therapist/children/:childId/adherence", async (req, res) => {
    if (!requireAuth(req, res) || !requireTherapist(req, res)) return;
    const childId = Number(req.params.childId);
    if (!(await assertTherapistAccessToChild(req.sessionUser.id, childId, storage, res, req))) return;
    const summary = await buildTherapistSummary(storage, req.sessionUser.id, childId);
    if (!summary) return apiErr(res, 403, "FORBIDDEN", "Access denied.");
    res.json({ adherence28d: summary.adherence28d });
  });

  app.get("/api/therapist/children/:childId/sessions", async (req, res) => {
    if (!requireAuth(req, res) || !requireTherapist(req, res)) return;
    const childId = Number(req.params.childId);
    if (!(await assertTherapistAccessToChild(req.sessionUser.id, childId, storage, res, req))) return;
    const logs = await storage.getSessionLogs(childId, { limit: 100 });
    res.json({ logs, total: logs.length });
  });

  app.get("/api/therapist/children/:childId/export", async (req, res) => {
    if (!requireAuth(req, res) || !requireTherapist(req, res)) return;
    const childId = Number(req.params.childId);
    if (!(await assertTherapistAccessToChild(req.sessionUser.id, childId, storage, res, req))) return;
    const child = await storage.getChildProfile(childId);
    const summary = await buildTherapistSummary(storage, req.sessionUser.id, childId);
    if (!child || !summary) return apiErr(res, 403, "FORBIDDEN", "Access denied.");

    const { behaviorEvents: abcEvents } = await loadBehaviorEventsForWindow(storage, childId, 28);
    const completions = await storage.getCompletionsSince(childId, addDays(new Date(), -28));
    const logs = await storage.getSessionLogs(childId, { limit: 200 });
    const recs = await loadBehaviorRecommendations(storage, childId, 28);

    res.json(
      therapistExportResponseSchema.parse({
        schemaVersion: "1.0.0",
        exportedAt: new Date().toISOString(),
        exportedBy: { therapistId: req.sessionUser.id, displayName: req.sessionUser.name },
        child: { displayName: child.name, ageMonths: null },
        windowDays: 28,
        activePatterns: recs.patterns.map((p) => ({
          patternId: p.patternId,
          severity: p.severity,
          title: p.title,
          summary: p.summary,
          evidence: {
            count: p.evidence.count,
            threshold: p.evidence.threshold ?? 0,
            windowDays: p.evidence.windowDays,
          },
        })),
        carePlanItems: summary.carePlanItems,
        abcEvents: abcEvents.map((e) => ({
          occurredAt: new Date(e.occurredAt as Date).toISOString(),
          antecedent: e.antecedent,
          behavior: e.behavior,
          consequence: e.consequence,
          severity: e.severity,
          contextTags: (e.contextTags as string[]) ?? [],
        })),
        adherence28d: summary.adherence28d,
        completions: completions.map((c) => ({
          interventionId: c.interventionId,
          title:
            INTERVENTION_CATALOG[c.interventionId as keyof typeof INTERVENTION_CATALOG]?.title ??
            c.interventionId,
          completedAt: new Date(c.completedAt as Date).toISOString(),
          source: c.source as "manual" | "inferred",
        })),
        sessionSummary: {
          totalSessions: logs.length,
          avgDurationMins: null,
          communicationTaps: logs.filter((l) => l.eventType === "communication").length,
          regulationRequests: 0,
        },
      }),
    );
  });

  // ── Crisis ─────────────────────────────────────────────────────────────────
  app.post("/api/crisis/sos", async (req, res) => {
    if (!requireAuth(req, res) || !requireCaregiver(req, res)) return;
    const parsed = sosBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return apiErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid body");
    }

    const childId =
      parsed.data.childId ??
      (req as AuthReq & { defaultChildId?: number }).defaultChildId;
    if (childId == null) return apiErr(res, 400, "VALIDATION_ERROR", "childId required.");

    const child = await storage.getChildProfile(childId);
    if (!child) return apiErr(res, 404, "NOT_FOUND", "Child not found.");
    if (!assertOwnsChild(req.sessionUser.id, child.userId, res)) return;
    // 1.3c: a synthetic household's SOS is recorded and shown in app so the journey can run; deliverCrisisAlert
    // sends it no email.

    // 2.5: never suppressed; a repeat press joins only a recent, unacknowledged SOS (crisisHumanSignal.ts).
    const slot = await claimHumanAlertSlot(storage, childId, "caregiver_sos");
    if (slot.kind === "duplicate") {
      const existing = slot.existing;
      const deliverySummary = await buildDeliverySummary(
        storage,
        existing.id,
        req.sessionUser.id,
        req.sessionUser.email,
      );
      return res.status(200).json({
        schemaVersion: VERSION_CRISIS,
        eventId: existing.id,
        status: existing.status,
        firedAt: new Date(existing.firedAt as Date).toISOString(),
        isDuplicate: true,
        message: "An SOS alert is already open for this child.",
        deliverySummary,
      });
    }

    // SAF-01: a person's SOS is never lost because the BLM failed. Severity is best-effort; "urgent" is the default.
    const severity = await sosSeverityBestEffort(storage, childId);

    const event = await storage.insertCrisisEvent({
      childId,
      triggerType: "caregiver_sos",
      severity,
      triggerPayload: {
        note: parsed.data.note ?? null,
        triggeredAt: new Date().toISOString(),
      },
    });

    try {
      await deliverCrisisAlert(event, storage);
    } catch (e) {
      logger.error(
        { err: e instanceof Error ? e.message : String(e), crisisEventId: event.id },
        "[sos] alert delivery failed",
      );
    }
    // D-8 (crisis audit F3): with delivery, so an alert this evaluation raises reaches the caregiver (sweeps skip it
    // later because it is already open).
    runCrisisEvaluationForChildWithDelivery(storage, childId, "manual_sos").catch((err: unknown) => {
      logger.error(
        { err: err instanceof Error ? err.message : String(err), childId },
        "[sos] follow-up crisis evaluation failed",
      );
    });

    const deliverySummary = await buildDeliverySummary(
      storage,
      event.id,
      req.sessionUser.id,
      req.sessionUser.email,
    );

    res.status(201).json({
      schemaVersion: VERSION_CRISIS,
      eventId: event.id,
      severity: event.severity,
      status: event.status,
      firedAt: new Date(event.firedAt as Date).toISOString(),
      isDuplicate: false,
      message: "SOS alert created. Delivery has been queued for caregivers and linked therapists.",
      deliverySummary,
    });
  });

  app.post("/api/crisis/child-signal", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = childSafetySignalBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return apiErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid body");
    }

    // On a locked tablet the signal defaults to the pinned child and may name no other (AUTHZ-1 F-1).
    const childId =
      parsed.data.childId ?? req.childMode?.childId ?? (req as AuthReq & { defaultChildId?: number }).defaultChildId;
    if (childId == null) return apiErr(res, 400, "VALIDATION_ERROR", "childId required.");
    if (!assertChildModeChild(req, res, childId)) return;

    const child = await storage.getChildProfile(childId);
    if (!child) return apiErr(res, 404, "NOT_FOUND", "Child not found.");
    if (!assertOwnsChild(req.sessionUser.id, child.userId, res)) return;

    const { boardId, tileId } = parsed.data;
    if (!isSafetyHotspot(boardId, tileId)) {
      return apiErr(res, 400, "VALIDATION_ERROR", "Tile is not a registered safety signal.");
    }

    const hotspot = getAacHotspot(boardId, tileId);
    if (!hotspot) {
      return apiErr(res, 400, "VALIDATION_ERROR", "Unknown safety tile.");
    }

    // 2.5: a child's safety tile is never suppressed; a repeat press joins only a recent, unacknowledged alert.
    const slot = await claimHumanAlertSlot(storage, childId, "child_safety_signal");
    if (slot.kind === "duplicate") {
      const existing = slot.existing;
      const deliverySummary = await buildDeliverySummary(
        storage,
        existing.id,
        req.sessionUser.id,
        req.sessionUser.email,
      );
      return res.status(200).json({
        schemaVersion: VERSION_CRISIS,
        eventId: existing.id,
        status: existing.status,
        firedAt: new Date(existing.firedAt as Date).toISOString(),
        isDuplicate: true,
        // The child's tablet shows this message.
        message: "A grown-up already knows. Help is on the way.",
        deliverySummary,
      });
    }

    const event = await storage.insertCrisisEvent({
      childId,
      triggerType: "child_safety_signal",
      severity: "critical",
      triggerPayload: {
        boardId,
        tileId,
        tileLabel: hotspot.label,
        speak: hotspot.speak,
        triggeredAt: new Date().toISOString(),
        source: "child_tablet",
      },
    });

    try {
      await deliverCrisisAlert(event, storage);
    } catch (e) {
      logger.error(
        { err: e instanceof Error ? e.message : String(e), crisisEventId: event.id },
        "[child-signal] alert delivery failed",
      );
    }

    const deliverySummary = await buildDeliverySummary(
      storage,
      event.id,
      req.sessionUser.id,
      req.sessionUser.email,
    );

    res.status(201).json({
      schemaVersion: VERSION_CRISIS,
      eventId: event.id,
      severity: event.severity,
      status: event.status,
      firedAt: new Date(event.firedAt as Date).toISOString(),
      isDuplicate: false,
      message: "Safety alert sent. A grown-up has been notified.",
      deliverySummary,
    });
  });

  app.get("/api/crisis/events", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const childId = req.query.childId ? Number(req.query.childId) : null;
    if (childId == null) return apiErr(res, 400, "VALIDATION_ERROR", "childId query required.");

    const child = await storage.getChildProfile(childId);
    if (!child) return apiErr(res, 404, "NOT_FOUND", "Child not found.");

    if (!(await assertChildAccess(req, res, storage, child.userId, childId, "read"))) return;

    const all = await storage.listCrisisEventsForChild(childId);
    const open = await Promise.all(
      all
        .filter((e) => e.status !== "resolved")
        .sort(byCrisisImportance)
        .map(async (e) =>
          serializeCrisisEvent(
            e,
            await buildDeliverySummary(storage, e.id, req.sessionUser.id, req.sessionUser.email),
          ),
        ),
    );
    const thirtyDaysAgo = Date.now() - 30 * 86_400_000;
    const recent = all
      .filter((e) => e.status === "resolved" && new Date(e.firedAt as Date).getTime() >= thirtyDaysAgo)
      .slice(0, 10)
      .map((e) => serializeCrisisEvent(e));

    res.json(crisisEventListResponseSchema.parse({ schemaVersion: VERSION_CRISIS, childId, open, recent }));
  });

  app.get("/api/crisis/health", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const childId = req.query.childId ? Number(req.query.childId) : null;
    if (childId == null || !Number.isFinite(childId)) {
      return apiErr(res, 400, "VALIDATION_ERROR", "childId query required.");
    }

    const child = await storage.getChildProfile(childId);
    if (!child) return apiErr(res, 404, "NOT_FOUND", "Child not found.");

    if (!(await assertChildAccess(req, res, storage, child.userId, childId, "read"))) return;

    const checkedAt = new Date();
    const [events, snapshots, suppressions] = await Promise.all([
      storage.listCrisisEventsForChild(childId),
      storage.listCrisisSignalSnapshots(childId, 8),
      storage.getCrisisSuppressionRules(childId),
    ]);
    const openEvents = events.filter((e) => e.status !== "resolved");
    const byStatus = openEvents.reduce<Record<string, number>>((acc, event) => {
      acc[event.status] = (acc[event.status] ?? 0) + 1;
      return acc;
    }, {});

    const summaries = await Promise.all(
      openEvents.map((event) =>
        buildDeliverySummary(storage, event.id, req.sessionUser.id, req.sessionUser.email),
      ),
    );
    const deliveries = summaries.reduce(
      (acc, summary) => {
        if (summary.inApp === "pending") acc.pending += 1;
        if (summary.email === "pending") acc.pending += 1;
        if (summary.email === "failed") acc.failed += 1;
        if (summary.email === "failed_permanent") acc.failedPermanent += 1;
        return acc;
      },
      { pending: 0, failed: 0, failedPermanent: 0 },
    );

    const activeSuppressions = suppressions
      .filter((rule) => new Date(rule.suppressedUntil as Date) > checkedAt)
      .map((rule) => ({
        triggerType: rule.triggerType as CrisisTriggerType,
        suppressedUntil: new Date(rule.suppressedUntil as Date).toISOString(),
      }));
    const latestSnapshot = snapshots[0];
    const latestAgeHours = latestSnapshot
      ? Math.round((checkedAt.getTime() - new Date(latestSnapshot.capturedAt as Date).getTime()) / 36_000) / 100
      : null;

    let evaluation: Awaited<ReturnType<typeof evaluateCrisisTriggers>> | null = null;
    let evaluationError: string | null = null;
    try {
      evaluation = await evaluateCrisisTriggers({ childId, now: checkedAt }, storage);
    } catch (e) {
      evaluationError = e instanceof Error ? e.message : String(e);
    }

    const checks: z.infer<typeof crisisHealthResponseSchema>["checks"] = [];
    const criticalOpen = openEvents.filter((e) => e.severity === "critical").length;
    checks.push({
      name: "open_events",
      status: criticalOpen > 0 || byStatus.escalated ? "critical" : openEvents.length > 0 ? "warning" : "ok",
      message:
        openEvents.length === 0
          ? "No open crisis events."
          : `${openEvents.length} open crisis event(s), ${criticalOpen} critical.`,
      details: { byStatus },
    });
    checks.push({
      name: "delivery",
      status:
        deliveries.failedPermanent > 0
          ? "critical"
          : deliveries.failed > 0 || deliveries.pending > 0
            ? "warning"
            : "ok",
      message:
        deliveries.failedPermanent > 0
          ? "One or more crisis alert deliveries failed permanently."
          : deliveries.failed > 0
            ? "One or more crisis alert deliveries are waiting for retry."
            : deliveries.pending > 0
              ? "One or more crisis alert deliveries are still pending."
              : "Crisis alert deliveries for this viewer are clear.",
      details: deliveries,
    });
    checks.push({
      name: "signal_snapshots",
      status:
        snapshots.length < CRISIS_BEHAVIOR_TUNING.minPersistentSnapshots
          ? "warning"
          : latestAgeHours != null && latestAgeHours > CRISIS_BEHAVIOR_TUNING.maxSnapshotAgeDays * 24
            ? "warning"
            : "ok",
      message:
        snapshots.length < CRISIS_BEHAVIOR_TUNING.minPersistentSnapshots
          ? "Crisis detection needs more analysis history before persistent-pattern checks are fully reliable."
          : "Crisis signal history is available.",
      details: {
        count: snapshots.length,
        latestAgeHours,
        minPersistentSnapshots: CRISIS_BEHAVIOR_TUNING.minPersistentSnapshots,
      },
    });
    checks.push({
      name: "suppression",
      status: activeSuppressions.length > 0 ? "warning" : "ok",
      message:
        activeSuppressions.length > 0
          ? `${activeSuppressions.length} trigger type(s) are temporarily suppressed after resolution.`
          : "No active crisis suppression rules.",
    });
    checks.push({
      name: "engine_evaluation",
      status: evaluationError
        ? "critical"
        : (evaluation?.triggered.length ?? 0) > 0
          ? "critical"
          : "ok",
      message: evaluationError
        ? "Crisis trigger evaluation failed."
        : (evaluation?.triggered.length ?? 0) > 0
          ? "Crisis trigger evaluation would fire new event(s)."
          : "Crisis trigger evaluation completed without new events.",
      details: evaluationError
        ? { error: evaluationError }
        : { triggered: evaluation?.triggered ?? [], suppressed: evaluation?.suppressed ?? [] },
    });

    const overall = checks.some((c) => c.status === "critical")
      ? "action_required"
      : checks.some((c) => c.status === "warning")
        ? "needs_attention"
        : "ok";

    res.json(
      crisisHealthResponseSchema.parse({
        schemaVersion: VERSION_CRISIS,
        childId,
        checkedAt: checkedAt.toISOString(),
        status: overall,
        checks,
        openEvents: {
          total: openEvents.length,
          critical: criticalOpen,
          byStatus,
        },
        deliveries,
        signalSnapshots: {
          count: snapshots.length,
          latestCapturedAt: latestSnapshot ? new Date(latestSnapshot.capturedAt as Date).toISOString() : null,
          latestAgeHours,
        },
        activeSuppressions,
        evaluation: {
          triggeredCount: evaluation?.triggered.length ?? 0,
          suppressedCount: evaluation?.suppressed.length ?? 0,
          evaluated: evaluation?.evaluated ?? [],
        },
      }),
    );
  });

  const transition =
    (targetStatus: CrisisStatus, bodySchema: z.ZodTypeAny, afterResolve?: boolean) =>
    async (req: Request, res: Response) => {
      if (!requireAuth(req, res)) return;
      const eventId = Number(req.params.id);
      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        return apiErr(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid body");
      }

      const event = await storage.getCrisisEvent(eventId);
      if (!event) return apiErr(res, 404, "NOT_FOUND", "Crisis event not found.");

      const child = await storage.getChildProfile(event.childId);
      if (!child) return apiErr(res, 404, "NOT_FOUND", "Child not found.");

      // 2.5 (F-2): a linked therapist sees the alert but cannot change it. Their acknowledgement would quieten the
      // caregiver's banner, and their resolve would close it, before the caregiver had seen it.
      if (sessionRole(req) !== "caregiver") {
        return apiErr(res, 403, "FORBIDDEN", "Only the child's caregiver can acknowledge, escalate or resolve an alert.");
      }
      if (!assertOwnsChild(req.sessionUser.id, child.userId, res)) return;

      const allowed = VALID_TRANSITIONS[event.status as CrisisStatus];
      if (!allowed.includes(targetStatus)) {
        return apiErr(res, 409, "INVALID_TRANSITION", `Cannot transition from ${event.status} to ${targetStatus}.`, {
          currentStatus: event.status,
          allowedTransitions: allowed,
        });
      }

      const now = new Date();
      const fields: Parameters<IStorage["updateCrisisEventStatus"]>[1] = { status: targetStatus };
      const payload = { ...(event.triggerPayload as Record<string, unknown>) };

      if (targetStatus === "acknowledged") {
        fields.acknowledgedAt = now;
        fields.acknowledgedBy = req.sessionUser.id;
        if (parsed.data?.note) {
          payload.acknowledgeNote = parsed.data.note;
          fields.triggerPayload = payload;
        }
      }
      if (targetStatus === "escalated") {
        fields.escalatedAt = now;
        fields.escalatedBy = req.sessionUser.id;
        // D-3: escalating straight from open also records that the caregiver saw it.
        if (!event.acknowledgedAt) {
          fields.acknowledgedAt = now;
          fields.acknowledgedBy = req.sessionUser.id;
        }
        payload.escalation = parsed.data;
        fields.triggerPayload = payload;
      }
      if (targetStatus === "resolved") {
        fields.resolvedAt = now;
        fields.resolvedBy = req.sessionUser.id;
        fields.resolutionNote = parsed.data?.resolutionNote ?? null;
      }

      const updated = await storage.updateCrisisEventStatus(eventId, fields);

      let suppressedUntil: Date | null = null;
      const hours = afterResolve ? suppressionHoursAfterResolve(event.triggerType as CrisisTriggerType) : null;
      if (hours != null) {
        suppressedUntil = new Date(now.getTime() + hours * 3_600_000);
        await storage.upsertCrisisSuppressionRule({
          childId: event.childId,
          triggerType: event.triggerType as CrisisTriggerType,
          suppressedUntil,
          createdByEvent: event.id,
        });
      }

      res.json(
        crisisTransitionResponseSchema.parse({
          schemaVersion: VERSION_CRISIS,
          eventId: updated.id,
          previousStatus: event.status,
          newStatus: targetStatus,
          transitionedAt: now.toISOString(),
          transitionedBy: req.sessionUser.id,
          suppressedUntil: suppressedUntil?.toISOString() ?? null,
        }),
      );
    };

  app.post("/api/crisis/events/:id/acknowledge", transition("acknowledged", acknowledgeBodySchema));
  app.post("/api/crisis/events/:id/escalate", transition("escalated", escalateBodySchema));
  app.post("/api/crisis/events/:id/resolve", transition("resolved", resolveBodySchema, true));

  app.post("/api/crisis/events/:id/viewed", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const eventId = Number(req.params.id);
    if (!Number.isFinite(eventId)) return apiErr(res, 400, "VALIDATION_ERROR", "Invalid event id");

    const event = await storage.getCrisisEvent(eventId);
    if (!event) return apiErr(res, 404, "NOT_FOUND", "Crisis event not found");

    const child = await storage.getChildProfile(event.childId);
    if (!child) return apiErr(res, 404, "NOT_FOUND", "Child not found");

    if (sessionRole(req) === "caregiver") {
      if (!assertOwnsChild(req.sessionUser.id, child.userId, res)) return;
    } else {
      if (!(await assertTherapistAccessToChild(req.sessionUser.id, event.childId, storage, res, req))) return;
    }

    await storage.updateCrisisAlertDelivery(
      eventId,
      req.sessionUser.id,
      "in_app",
      "delivered",
      undefined,
      1,
      new Date(),
    );

    res.status(200).json({ schemaVersion: VERSION_CRISIS, eventId, viewed: true });
  });
}

export async function runCrisisEvaluationForChildWithDelivery(
  storage: IStorage,
  childId: number,
  source: import("./crisisEngine").CrisisEvaluationSource = "sweep",
): Promise<number> {
  return runCrisisEvaluationForChild(storage, childId, source, (event) =>
    deliverCrisisAlert(event, storage),
  );
}

export async function runCrisisSweep(storage: IStorage): Promise<void> {
  const verbose = process.env.CRISIS_SWEEP_VERBOSE === "1";
  if (verbose) console.log("[crisis-sweep] starting");
  try {
    const activeChildIds = await storage.getActiveChildIdsForCrisisSweep(30);
    let fired = 0;
    for (const childId of activeChildIds) {
      try {
        fired += await runCrisisEvaluationForChildWithDelivery(storage, childId, "sweep");
      } catch (e) {
        console.error(`[crisis-sweep] child ${childId} failed`, e);
      }
    }
    if (fired > 0 || verbose) {
      console.log(`[crisis-sweep] complete — ${activeChildIds.length} children, ${fired} new event(s)`);
    }
  } catch (e) {
    console.error("[crisis-sweep] failed", e);
  }
}
