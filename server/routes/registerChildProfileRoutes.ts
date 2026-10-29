import type { Express } from "express";
import type { UpdateChildProfileRequest } from "@shared/schema";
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
import { normalizeScreenTimeSettings } from "@shared/parentalControls";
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
import { applyAdaptiveEvent, getAdaptiveReadModel, reconcileAdaptiveBaseline } from "../adaptiveEngine";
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

/**
 * AU-PLAY-01: the only self-service profile mutation the child tablet performs today is
 * picking an avatar. The path itself is allowlisted for child-mode sessions (childModeGate),
 * but the fields it may submit are additionally restricted here — same "exclude at the
 * boundary" technique used for playtimeEnabled, applied per-request instead of
 * statically since it only applies while childMode is active.
 */
const childModeChildProfileUpdateSchema = z
  .object({
    childId: z.number().int().positive().optional(),
    avatar: z.string().min(1),
  })
  .strict();

export function registerChildProfileRoutes(app: Express): void {
  // —— Child profile (session-aware) ——
  app.get(api.childProfile.get.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.childProfile.get.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const profile = await storage.getChildProfile(childId);
    if (!profile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, profile.userId, res)) return;
    res.json(profile);
  });

  app.put(api.childProfile.update.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      if (req.childMode?.active) {
        const narrow = childModeChildProfileUpdateSchema.safeParse(req.body);
        if (!narrow.success) {
          return res.status(400).json({
            message: "Only the avatar can be changed while a child is using this tablet.",
          });
        }
      }
      const input = api.childProfile.update.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const { childId: _ignoredChildId, acknowledgeSetup, ...restInput } = input;
      const payload: UpdateChildProfileRequest = { ...restInput };
      // D-1: only the server records setup, when the child's owner confirms it.
      if (acknowledgeSetup) payload.setupAcknowledgedAt = new Date();
      if (input.communicationBoard !== undefined) {
        payload.communicationBoard = normalizeCommunicationBoard(input.communicationBoard);
      }
      if (input.screenTimeSettings !== undefined) {
        payload.screenTimeSettings = normalizeScreenTimeSettings(input.screenTimeSettings);
      }
      const profile = await storage.updateChildProfile(childId, payload);
      if (!profile) return res.status(404).json({ message: "Profile not found" });

      try {
        await reconcileAdaptiveBaseline(storage, childId, "caregiver");
      } catch (e) {
        console.error("[child-profile] adaptive reconcile failed (non-fatal)", e);
      }

      res.json(profile);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

}
