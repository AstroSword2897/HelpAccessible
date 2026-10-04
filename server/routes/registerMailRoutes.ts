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
import { claimMailgunWebhookToken, mailgunWebhookToken, releaseMailgunWebhookToken } from "../mailgun";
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

/** Only `NODE_ENV=development` (the dev server); production, test and any other value: off. */
export function isTestInboxEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === "development";
}

export function registerMailRoutes(app: Express): void {
  const mailAdapter = createMailgunReceivingAdapter();
  app.post("/api/webhooks/mailgun/events", async (req, res) => {
    try {
      if (!mailAdapter.verifyWebhookSignature(req.body)) {
        return res.status(401).json({ message: "Invalid Mailgun signature" });
      }
      // A replayed (already seen) token is acknowledged without processing it again.
      const token = mailgunWebhookToken(req.body);
      if (!token || !(await claimMailgunWebhookToken(token))) {
        return res.json({ ok: true, duplicate: true });
      }
      let result: Awaited<ReturnType<typeof ingestThirdPartyWebhook>>;
      try {
        result = await ingestThirdPartyWebhook(req.body);
      } catch (error) {
        // Processing failed: give the claim back so Mailgun's retry of this same signed payload is handled.
        await releaseMailgunWebhookToken(token);
        throw error;
      }
      res.json({ ok: true, eventType: result.eventType, messageId: result.message?.id ?? null });
    } catch (error) {
      console.error("[mailgun webhook]", error);
      res.status(500).json({ message: "Mailgun webhook failed" });
    }
  });

  // The Test Inbox is a development tool (docs/INTEGRATION.md): it reads a shared Mailgun mailbox that
  // receives password-reset mail. Outside development the routes do not exist — hiding the page in the
  // client is not a boundary (AUDIT-2 AUX-AUD-02).
  if (!isTestInboxEnabled()) return;

  app.get("/api/email/test-inbox", async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const limit = Math.max(1, Math.min(100, Number(req.query.limit ?? 25)));
      const inbox = await syncThirdPartyTestInbox(limit);
      res.json({
        connection: inbox.connection,
        mailbox: inbox.mailbox,
        messages: inbox.messages,
        provider: inbox.status.provider,
        providerConfigured: inbox.status.providerConfigured,
        mailboxAddress: inbox.status.mailboxAddress,
        syncStatus: inbox.status.syncStatus,
        syncMessage: inbox.status.syncMessage,
      });
    } catch (error) {
      console.error("[test inbox list]", error);
      res.status(500).json({ message: "Could not load test inbox" });
    }
  });

  app.get("/api/email/test-inbox/:id", async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ message: "Invalid message id" });
      }
      const detail = await getThirdPartyMessageDetail(id);
      const raw = req.query.raw === "1";
      if (raw) {
        if (!detail.rawMime) {
          return res.status(404).json({ message: "Raw MIME is not available for this message" });
        }
        res.type("message/rfc822").send(detail.rawMime);
        return;
      }
      res.json(detail);
    } catch (error) {
      if ((error as { status?: number }).status === 404) {
        return res.status(404).json({ message: error instanceof Error ? error.message : "Message not found" });
      }
      console.error("[test inbox read]", error);
      res.status(500).json({ message: "Could not retrieve stored message" });
    }
  });
}
