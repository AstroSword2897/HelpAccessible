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
import { loadBehaviorRecommendations, severityCountsFromAbcEvents, buildRecommendationsIdempotencyKey } from "../behaviorPhase3";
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
  ensureMvpData,
} from "./httpContext";

export function registerAdaptiveRoutes(app: Express): void {
  app.get(api.adaptive.getState.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.adaptive.getState.query.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, Number(parsed.data.childId));
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const readModel = await getAdaptiveReadModel(storage, childId);
      res.json(readModel);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.adaptive.listHistory.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.adaptive.listHistory.query.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, Number(parsed.data.childId));
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const [snapshots, audits] = await Promise.all([
        storage.listAdaptiveStateSnapshots(childId, { limit: parsed.data.limit, offset: parsed.data.offset }),
        storage.listAdaptiveAuditEvents(childId, { limit: parsed.data.limit, offset: parsed.data.offset }),
      ]);
      const snapshotBySequence = new Map(snapshots.map((snapshot) => [snapshot.sequenceNumber, snapshot]));
      const history = audits
        .map((audit) => {
          const snapshot = snapshotBySequence.get(audit.sequenceNumber);
          if (!snapshot) return null;
          return { snapshot, event: audit.event };
        })
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
      res.json(history);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.adaptive.applyEvent.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.adaptive.applyEvent.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, Number(input.childId));
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const result = await applyAdaptiveEvent(storage, { ...input, childId });
      res.status(201).json({
        snapshot: result.snapshot,
        uiContract: result.audit.uiContract,
        audit: result.audit,
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  /** Neural TTS: proxies to Coqui/XTTS (or compatible) when VOICE_TTS_SERVICE_URL is set */
  app.get(api.voiceHealth.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const health = await probeVoiceServiceHealth();
      res.json(health);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.voiceWarmup.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const result = await warmVoiceService();
      res.status(result.ok ? 200 : 503).json(result);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.voicePrepareSpeakable.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.voicePrepareSpeakable.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const result = await prepareSpeakableForChild(input.text, childId);
      res.json(result);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0]?.message ?? "Invalid input" });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.pronunciationOverrides.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.pronunciationOverrides.list.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const rows = await listPronunciationOverrides(childId);
      res.json(rows);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.pronunciationOverrides.upsert.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.pronunciationOverrides.upsert.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const row = await upsertPronunciationOverride({
        childId,
        term: input.term,
        spoken: input.spoken,
        category: input.category,
        verified: true,
        source: "caregiver",
      });
      res.json(row);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0]?.message ?? "Invalid input" });
      }
      const status = err && typeof err === "object" && "status" in err ? Number((err as { status: number }).status) : 500;
      res.status(status >= 400 && status < 600 ? status : 500).json({
        message: err instanceof Error ? err.message : "Internal Server Error",
      });
    }
  });

  app.delete(api.pronunciationOverrides.remove.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id < 1) {
        return res.status(400).json({ message: "Invalid id" });
      }
      const parsed = api.pronunciationOverrides.remove.query.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed.data.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const ok = await deletePronunciationOverride(id, childId);
      if (!ok) return res.status(404).json({ message: "Override not found" });
      res.json({ ok: true as const });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.voiceSpeak.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.voiceSpeak.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const board = normalizeCommunicationBoard(existing.communicationBoard);
      if (!board.voice?.caregiverConsentAt) {
        await recordSystemVoiceEvent(storage, {
          component: "routes",
          eventType: "consent_blocked",
          provider: "server",
          failureCode: "voice_synthesis_consent_required",
        });
        return res.status(403).json({ message: "Caregiver consent required for voice synthesis." });
      }
      const enrollmentId = board.voice?.enrollmentId ?? null;
      // Fine-tuned GPT decoder intentionally not used at synthesis time: zero-shot cloning
      // (with the enrollment-side fixes — multi-clip conditioning, silence trim, renormalized
      // speaker embedding) sounded more natural in practice. Training still runs in the
      // background and finetuneId is still persisted, in case this gets revisited later.
      const finetuneId = null;
      const prepared = await prepareSpeakableForChild(input.text, childId);
      const result = await proxyVoiceSynthesis({
        childId,
        enrollmentId,
        finetuneId,
        ...input,
        text: prepared.speakable || input.text,
      });
      if ("error" in result) {
        return res.status(result.status).json({ message: result.error });
      }
      res.setHeader("Content-Type", result.contentType);
      res.setHeader("Cache-Control", "no-store");
      res.send(result.buffer);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  /** Neural TTS streaming: pipes AUX1-framed WAV chunks from the voice microservice */
  app.post(api.voiceSpeakStream.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.voiceSpeakStream.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const board = normalizeCommunicationBoard(existing.communicationBoard);
      if (!board.voice?.caregiverConsentAt) {
        await recordSystemVoiceEvent(storage, {
          component: "routes",
          eventType: "consent_blocked",
          provider: "server",
          failureCode: "voice_stream_consent_required",
        });
        return res.status(403).json({ message: "Caregiver consent required for voice synthesis." });
      }
      const enrollmentIdStream = board.voice?.enrollmentId ?? null;
      // See comment on finetuneId above — intentionally not applying the fine-tuned decoder.
      const finetuneIdStream = null;
      const preparedStream = await prepareSpeakableForChild(input.text, childId);
      const result = await proxyVoiceSynthesisStream({
        childId,
        enrollmentId: enrollmentIdStream,
        finetuneId: finetuneIdStream,
        ...input,
        text: preparedStream.speakable || input.text,
      });
      if ("error" in result) {
        return res.status(result.status).json({ message: result.error });
      }
      res.setHeader("Content-Type", result.contentType);
      res.setHeader("X-AuXel-Tts-Stream", "auxel-v1");
      res.setHeader("Cache-Control", "no-store");
      try {
        await pipeline(result.stream, res);
      } catch {
        if (!res.headersSent) {
          res.status(500).json({ message: "Stream failed" });
        } else {
          res.end();
        }
      }
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

}
