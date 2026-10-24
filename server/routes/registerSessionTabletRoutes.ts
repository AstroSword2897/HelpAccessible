import type { Express } from "express";
import { storage } from "../storage";
import { api, authApi, VOICE_CLIP_MAX_BYTES, VOICE_CLIPS_MAX_TOTAL_BYTES } from "@shared/routes";
import { z } from "zod";
import {
  hashPassword,
  isLegacyScryptPasswordHash,
  verifyPassword,
  verifyRecaptchaV3,
  verifyRecaptchaV2,
} from "../auth";
import { generatePasswordResetOtp, hashDigestsEqual, hashToken } from "../security/token";
import { checkOtpSendRateLimit } from "../security/otpSendRateLimit";
import { PASSWORD_RESET_OTP_TTL_MS } from "@shared/passwordReset";
import {
  getPasswordResetMailServiceStatus,
  sendPasswordResetOtpEmail,
} from "../passwordResetEmail";
import { authRateLimit } from "../security/rateLimit";
import { assertOwnsChild } from "../security/authMiddleware";
import { normalizeCommunicationBoard } from "@shared/communicationBoard";
import { validateTabletEventPayload } from "@shared/communicationBoards";
import { deleteVoiceSample, getVoiceSample, storeVoiceSample } from "../voiceSamples";
import { pipeline } from "node:stream/promises";
import {
  recordBehavioralVoiceEvent,
  recordSystemVoiceEvent,
  serializeVoiceSystemSummary,
  serializeVoiceUsageSummary,
} from "../voiceTelemetry";
import { proxyVoiceEnroll, proxyVoiceSynthesis, proxyVoiceSynthesisStream, probeVoiceServiceHealth, warmVoiceService } from "../voiceTtsProxy";
import { prepareSpeakableForChild } from "../pronunciation/prepareForChild";
import {
  deletePronunciationOverride,
  listPronunciationOverrides,
  upsertPronunciationOverride,
} from "../pronunciation/store";
import { applyAdaptiveEvent, getAdaptiveReadModel } from "../adaptiveEngine";
import { getRuntimeSessionStore } from "../sessionStore";
import { createMailgunReceivingAdapter } from "../mail/providers/mailgunAdapter";
import {
  getThirdPartyMessageDetail,
  ingestThirdPartyWebhook,
  syncThirdPartyTestInbox,
} from "../mail/service";
import { computeBehaviorPatterns } from "@shared/behaviorPatterns";
import { normalizeTagsForStorage } from "@shared/behavior/normalize";
import {
  carePlanPatchFromRecommendations,
  toCarePlanItemSnapshot,
} from "@shared/behavior/carePlanPatch";
import {
  applyRecommendationsBodySchema,
  applyRecommendationsResponseSchema,
  interventionCompleteBodySchema,
  interventionCompleteResponseSchema,
  outcomesQuerySchema,
  outcomeResponseSchema,
  VERSION_APPLY_RECS,
  VERSION_COMPLETE,
  VERSION_OUTCOMES,
} from "@shared/behavior/phase3Schemas";
import { INTERVENTION_CATALOG, interventionIdSchema } from "@shared/behavior/interventionCatalog";
import { PATTERN_INTERVENTION_MAP } from "@shared/behavior/interventionRules";
import { computeAdherence7d, computeFrequencyTrend, computeRegulationTrend } from "@shared/behavior/outcomes";
import { toISODate, addDays } from "@shared/behavior/primitives";
import { loadBehaviorRecommendations, severityCountsFromAbcEvents, buildRecommendationsIdempotencyKey, invalidatePipelineCache } from "../behaviorPhase3";
import { applyRecommendationsWithAudit } from "../behaviorAuditService";
import { assessLearnerJourney } from "../journeyEngine";
import { runCrisisEvaluationForChildWithDelivery } from "../registerPhase4Routes";
import { requireCaregiver } from "../phase4Middleware";
import {
  requireAuth,
  resolveRequestedChildId,
  setSessionCookie,
  parseCookie,
  serializePasswordResetMailResult,
  parseProviderEventDate,
  requestWantsMailDebug,
  ensureDefaultPrompts,
} from "./httpContext";
import { logger } from "../log";
import { talkOperationForEvents, timeTalkRequest } from "../observability/talkMetrics";

export function registerSessionTabletRoutes(app: Express): void {
  // —— Session logs (session-aware) ——
  app.get(api.sessionLogs.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.sessionLogs.list.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
    const limit = parsed?.success ? parsed.data?.limit : undefined;
    const offset = parsed?.success ? parsed.data?.offset : undefined;
    const since = parsed?.success ? parsed.data?.since : undefined;
    const eventType = parsed?.success ? parsed.data?.eventType : undefined;
    const logs = await storage.getSessionLogs(childId, { limit, offset, since, eventType });
    res.json(logs);
  });

  app.get(api.sessionLogs.dailyCounts.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.sessionLogs.dailyCounts.query.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed.data.childId);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
    const days = parsed.data.days;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const counts = await storage.countSessionLogsByDay(childId, {
      since,
      eventType: parsed.data.eventType,
    });
    res.json(counts);
  });

  app.post(api.sessionLogs.create.path, async (req, res) => {
    timeTalkRequest(res, "log");
    try {
      if (!requireAuth(req, res)) return;
      const input = api.sessionLogs.create.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const log = await storage.createSessionLog({ ...input, childId });
      res.status(201).json(log);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      logger.error(
        { err: err instanceof Error ? err.message : String(err), path: api.sessionLogs.create.path },
        "session log create failed",
      );
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  // —— Tablet events (ship-standard ingest) ——
  // After dual-run soak, set AAC_MONOLITH_TABLET_EVENTS=0 (see docs/AAC_DUAL_RUN.md).
  const monolithTabletEvents =
    process.env.AAC_MONOLITH_TABLET_EVENTS?.trim().toLowerCase() !== "0" &&
    process.env.AAC_MONOLITH_TABLET_EVENTS?.trim().toLowerCase() !== "false";

  app.post(api.tabletEvents.ingest.path, async (req, res) => {
    if (!monolithTabletEvents) {
      return res.status(410).json({ message: "tablet events moved to aac-service" });
    }
    timeTalkRequest(res, "tap");
    try {
      if (!requireAuth(req, res)) return;
      const input = api.tabletEvents.ingest.input.parse(req.body);
      res.locals.talkOperation = talkOperationForEvents(input.events);
      const childId = await resolveRequestedChildId(req, input.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const events = input.events.map((e) => ({
        ...e,
        childId,
      }));
      for (const event of events) {
        const check = validateTabletEventPayload({
          eventType: event.eventType,
          payload: (event.payload ?? {}) as Record<string, unknown>,
        });
        if (!check.ok) {
          return res.status(400).json({ message: check.message, field: "events.payload" });
        }
      }
      const result = await storage.ingestTabletEvents(childId, events);
      await invalidatePipelineCache(childId).catch(() => undefined);
      runCrisisEvaluationForChildWithDelivery(storage, childId, "tablet_ingest").catch((e) =>
        console.error("[tablet/events] crisis evaluation failed (non-fatal)", e),
      );
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      console.error("[tablet/events]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.tabletEvents.list.path, async (req, res) => {
    if (!monolithTabletEvents) {
      return res.status(410).json({ message: "tablet events moved to aac-service" });
    }
    if (!requireAuth(req, res)) return;
    const parsed = api.tabletEvents.list.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

    const limit = parsed?.success ? parsed.data?.limit : undefined;
    const offset = parsed?.success ? parsed.data?.offset : undefined;
    const eventType = parsed?.success ? parsed.data?.eventType : undefined;
    const events = await storage.listTabletEvents(childId, { limit, offset, eventType });
    res.json(events);
  });

  // —— Prompts (session-aware) ——
  app.get(api.prompts.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    await ensureDefaultPrompts();
    const promptsList = await storage.getPrompts();
    res.json(promptsList);
  });

}
