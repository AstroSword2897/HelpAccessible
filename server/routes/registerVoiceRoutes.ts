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
import {
  deleteVoiceEmbeddings,
  proxyVoiceEnroll,
  proxyVoiceSynthesis,
  proxyVoiceSynthesisStream,
  probeVoiceServiceHealth,
  voiceEmbeddingItemsForChild,
  warmVoiceService,
} from "../voiceTtsProxy";
import { deletePendingVoiceItems } from "../accountDeletion/pendingVoiceDeletions";
import { recordVoiceEnrollmentRequest } from "../observability/metrics";
import { logger } from "../log";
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

export function registerVoiceRoutes(app: Express): void {
  // —— Communication board: voice sample (enrollment for future neural TTS) ——
  app.post(api.communicationVoice.upload.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.communicationVoice.upload.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const buf = Buffer.from(input.audioBase64, "base64");
      if (buf.length < 800) {
        return res.status(400).json({ message: "Recording too short — try at least a few seconds." });
      }
      if (buf.length > 6 * 1024 * 1024) {
        return res.status(400).json({ message: "Audio file too large (max 6 MB)." });
      }
      const board = normalizeCommunicationBoard(existing.communicationBoard);
      if (!board.voice?.caregiverConsentAt) {
        await recordSystemVoiceEvent(storage, {
          component: "routes",
          eventType: "consent_blocked",
          provider: "server",
          failureCode: "voice_upload_consent_required",
        });
        return res.status(403).json({ message: "Enable caregiver consent for voice features before uploading." });
      }
      await storeVoiceSample(childId, buf, input.mimeType);
      const voice = {
        ...board.voice,
        enrollmentStatus: "uploaded" as const,
        referenceAudioUrl: api.communicationVoice.get.path,
      };
      const profile = await storage.updateChildProfile(childId, {
        communicationBoard: normalizeCommunicationBoard({ ...board, voice }),
      });
      if (!profile) return res.status(404).json({ message: "Profile not found" });
      await recordBehavioralVoiceEvent(storage, {
        childId,
        board: profile.communicationBoard,
        eventType: "voice_sample_enrolled",
        provider: "server",
        uiActionId: "voiceEnrollmentSave",
      });
      res.json(profile);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.communicationVoice.get.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.communicationVoice.get.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const sample = await getVoiceSample(childId);
      if (!sample) return res.status(404).json({ message: "No voice sample" });
      res.setHeader("Content-Type", sample.mime);
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.send(sample.buffer);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.delete(api.communicationVoice.remove.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.communicationVoice.remove.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const board = normalizeCommunicationBoard(childProfile.communicationBoard);
      const hasSample = Boolean(await getVoiceSample(childId));
      if (!hasSample) return res.status(404).json({ message: "No voice sample" });
      // S3-4: voice-service's embeddings of this voice go too. Recorded before the sample and the
      // enrollment id are gone (they are what names the embeddings); a failure is left to the sweeper.
      const voiceItems = await voiceEmbeddingItemsForChild(childId);
      await storage.recordPendingVoiceDeletions(voiceItems);
      await deleteVoiceSample(childId);
      await storage.clearVoiceEnrollmentId(childId);
      await deletePendingVoiceItems(storage, deleteVoiceEmbeddings, voiceItems);
      const profile = await storage.updateChildProfile(childId, {
        communicationBoard: normalizeCommunicationBoard({
          ...board,
          voice: {
            ...board.voice,
            enrollmentStatus: "none",
            enrollmentClipCount: undefined,
            referenceAudioUrl: null,
            ttsMode: "browser",
          },
        }),
      });
      if (!profile) return res.status(404).json({ message: "Profile not found" });
      await recordBehavioralVoiceEvent(storage, {
        childId,
        board: profile.communicationBoard,
        eventType: "voice_sample_removed",
        provider: "server",
        uiActionId: "voiceEnrollmentRemove",
      });
      res.json(profile);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  // —— Multi-clip voice enrollment (wizard flow) ——
  app.post(api.voiceEnroll.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      // Authorize the requested child before validating clips. Besides avoiding unnecessary
      // audio parsing, this prevents malformed enrollment data from revealing route behavior
      // for a child owned by another household.
      const childRequest = z
        .object({ childId: z.number().int().positive().optional() })
        .passthrough()
        .safeParse(req.body);
      if (!childRequest.success) {
        return res.status(400).json({ message: childRequest.error.errors[0]?.message ?? "Invalid input" });
      }
      const childId = await resolveRequestedChildId(req, childRequest.data.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const input = api.voiceEnroll.input.parse(req.body);

      const board = normalizeCommunicationBoard(existing.communicationBoard);
      if (!board.voice?.caregiverConsentAt) {
        await recordSystemVoiceEvent(storage, {
          component: "routes",
          eventType: "consent_blocked",
          provider: "server",
          failureCode: "voice_enroll_consent_required",
        });
        return res.status(403).json({ message: "Enable caregiver consent for voice features before enrolling." });
      }

      let totalBytes = 0;
      for (const clip of input.clips) {
        const buf = Buffer.from(clip.audioBase64, "base64");
        if (buf.length < 800) return res.status(400).json({ message: "One or more clips are too short." });
        if (buf.length > VOICE_CLIP_MAX_BYTES) return res.status(400).json({ message: "One or more clips exceed 6 MB." });
        totalBytes += buf.length;
      }
      if (totalBytes > VOICE_CLIPS_MAX_TOTAL_BYTES) {
        return res.status(400).json({ message: "Total enrollment audio exceeds the maximum allowed size." });
      }

      const result = await proxyVoiceEnroll({ childId, ...input });
      if ("error" in result) {
        return res.status(result.status).json({ message: result.error });
      }

      // The enrollment counts as a success only once the sample is stored and the profile updated
      // (voice.enrollment_requests); failures before this point are recorded by proxyVoiceEnroll.
      let profile: Awaited<ReturnType<typeof storage.updateChildProfile>>;
      try {
        // Persist the first clip as a playback reference; voice quality comes from the averaged embeddings
        const firstClip = input.clips[0]!;
        const firstBuf = Buffer.from(firstClip.audioBase64, "base64");
        await storeVoiceSample(childId, firstBuf, firstClip.mimeType);
        await storage.setVoiceEnrollmentId(childId, result.enrollmentId);

        const voice = {
          ...board.voice,
          enrollmentStatus: "uploaded" as const,
          enrollmentClipCount: result.clipCount,
          referenceAudioUrl: api.communicationVoice.get.path,
          ttsMode: "server" as const,
          ...(input.defaultTone ? { defaultTone: input.defaultTone } : {}),
        };
        profile = await storage.updateChildProfile(childId, {
          communicationBoard: normalizeCommunicationBoard({ ...board, voice }),
        });
      } catch (err) {
        recordVoiceEnrollmentRequest("save_failed");
        throw err;
      }
      if (!profile) {
        recordVoiceEnrollmentRequest("save_failed");
        return res.status(404).json({ message: "Profile not found" });
      }
      recordVoiceEnrollmentRequest("success");
      // The enrollment is saved at this point, so a failed usage-event write must not turn it into a
      // 500: the caregiver would see a failure for an enrollment that took effect (and might retry),
      // and the response would disagree with the success just counted.
      try {
        await recordBehavioralVoiceEvent(storage, {
          childId,
          board: profile.communicationBoard,
          eventType: "voice_sample_enrolled",
          provider: "server",
          uiActionId: "voiceEnrollmentWizard",
        });
      } catch (err) {
        logger.warn(
          { event_type: "voice_enrollment_usage_event_failed", err: err instanceof Error ? err.message : String(err) },
          "voice enrollment saved but its usage event was not recorded",
        );
      }
      // The enrollment id stays on the server (VERIFY-2).
      res.json({ clipCount: result.clipCount, enrollmentStatus: "uploaded" });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0]?.message ?? "Invalid input", field: err.errors[0]?.path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.voiceAnalytics.event.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.voiceAnalytics.event.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const result = await recordBehavioralVoiceEvent(storage, {
        childId,
        board: childProfile.communicationBoard,
        ...input,
      });
      if (!result.ok) {
        await recordSystemVoiceEvent(storage, {
          component: "routes",
          eventType: "consent_blocked",
          provider: input.provider,
          failureCode: "voice_consent_required",
        });
        return res.status(403).json({ message: "Caregiver consent required for voice analytics." });
      }
      res.status(201).json({ ok: true });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.voiceAnalytics.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.voiceAnalytics.list.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const limit = parsed?.success ? parsed.data?.limit : undefined;
      const offset = parsed?.success ? parsed.data?.offset : undefined;
      const events = await storage.listVoiceUsageEvents(childId, { limit, offset });
      res.json(events);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.voiceAnalytics.summary.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.voiceAnalytics.summary.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const board = normalizeCommunicationBoard(childProfile.communicationBoard);
      const sampleEnrolled = board.voice?.enrollmentStatus === "uploaded";
      const behavioral = await storage.getVoiceUsageSummary(childId, sampleEnrolled);
      const system = await storage.getVoiceSystemSummary();
      res.json({
        childVoiceSummary: {
          childId,
          ...serializeVoiceUsageSummary(behavioral),
        },
        systemHealthSummary: serializeVoiceSystemSummary(system),
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

}
