import type { Express } from "express";
import { clientErrorMessage } from "../security/clientErrorMessage";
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
import { behaviorAbcWriteLimit, behaviorReadRateLimit } from "../security/rateLimit";
import { assertOwnsChild } from "../security/authMiddleware";
import { assertChildAccess } from "../security/childAccess";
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
import { applyAdaptiveEvent, getAdaptiveReadModel, reconcileAdaptiveBaseline } from "../adaptiveEngine";
import { applyInterventionAdaptiveEffects } from "@shared/behavior/adaptiveBridge";
import { learnerProfileInputSchema } from "@shared/behavior/learnerProfileSchema";
import { behaviorEventInScope } from "@shared/behavior/severityScope";
import { getRuntimeSessionStore } from "../sessionStore";
import { instructionalContextForChild } from "../instructionalContext";
import { commitCarePlanChoices, splitByGate } from "../behaviorGate";
import { RULESET_VERSION } from "@shared/behavior/rulesetVersion";
import type { InterventionId } from "@shared/behavior/interventionCatalog";
import { createMailgunReceivingAdapter } from "../mail/providers/mailgunAdapter";
import {
  getThirdPartyMessageDetail,
  ingestThirdPartyWebhook,
  syncThirdPartyTestInbox,
} from "../mail/service";
import { computeBehaviorPatterns } from "@shared/behaviorPatterns";
import { normalizeTagsForStorage } from "@shared/behavior/normalize";
import {
  excludeVerificationFromCaregiverFeed,
  isBlmVerificationEvent,
  isBlmVerificationTag,
} from "@shared/behavior/blmVerification";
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
import { loadBehaviorRecommendations, loadBehaviorEventsForWindow, severityCountsFromAbcEvents, buildRecommendationsIdempotencyKey } from "../behaviorPhase3";
import { applyRecommendationsWithAudit } from "../behaviorAuditService";
import { assessLearnerJourney } from "../journeyEngine";
import { invalidatePipelineCache } from "../behaviorPipelineCache";
import { runCrisisEvaluationForChildWithDelivery } from "../registerPhase4Routes";
import { requireCaregiver } from "../phase4Middleware";
import { isRagEvidenceEnabled } from "../rag/ragEnabled";
import { defaultEvidenceIndex, type EvidenceIndex } from "../rag/evidenceIndex";
import { evidenceForRecommendations } from "../rag/retrieve";
import { logger } from "../log";
import {
  recordBehaviorCarePlanChange,
  recordBehaviorCarePlanCompletion,
  recordBehaviorCarePlanTriedRecently,
  recordBehaviorPipelineEvidenceMissing,
  recordBehaviorRecommendationLifecycle,
  setBehaviorCarePlanItemsCurrent,
} from "../observability/metrics";
import type { EvidenceSet } from "@shared/rag/evidence";
import type { RankedIntervention } from "@shared/behavior/interventionRules";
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

/** READY-1 §1: the shortest rest after Done, for an idea no rule gives a cooldown; covers a double tap or a retry. */
const DOUBLE_DONE_WINDOW_MS = 60_000;

/** How recent an ABC moment must be to send its sensory signal to the live adaptive tablet. */
const LIVE_ADAPTIVE_WINDOW_MS = 60 * 60 * 1000;

type CarePlanComparable = {
  goalText: string;
  reviewDate: Date | string;
  notes?: string | null;
  status?: string | null;
};

function carePlanComparableKey(item: CarePlanComparable): string {
  return JSON.stringify([
    item.goalText.trim(),
    new Date(item.reviewDate).toISOString(),
    item.notes?.trim() ?? "",
    item.status ?? "active",
  ]);
}

/**
 * The manual-plan endpoint replaces the complete list and does not accept item ids. Exact matches are
 * unchanged; remaining old/new slots are updates, with any excess counted as creations or removals.
 */
export function carePlanChangeCounts(
  prior: readonly CarePlanComparable[],
  next: readonly CarePlanComparable[],
): { created: number; updated: number; removed: number } {
  const nextCounts = new Map<string, number>();
  for (const item of next) {
    const key = carePlanComparableKey(item);
    nextCounts.set(key, (nextCounts.get(key) ?? 0) + 1);
  }
  let unchanged = 0;
  for (const item of prior) {
    const key = carePlanComparableKey(item);
    const remaining = nextCounts.get(key) ?? 0;
    if (remaining > 0) {
      unchanged += 1;
      nextCounts.set(key, remaining - 1);
    }
  }
  const unmatchedPrior = prior.length - unchanged;
  const unmatchedNext = next.length - unchanged;
  const updated = Math.min(unmatchedPrior, unmatchedNext);
  return {
    updated,
    created: unmatchedNext - updated,
    removed: unmatchedPrior - updated,
  };
}

/** Mirrors the caregiver display rule without importing client code into the server bundle. */
export function presentedRecommendationCount(
  recommendations: readonly Pick<RankedIntervention, "eligible" | "reason">[],
): number {
  return recommendations.filter(
    (recommendation) =>
      !(
        recommendation.eligible === false &&
        (recommendation.reason === "unsigned_rule" || recommendation.reason === "feature_off")
      ),
  ).length;
}

/** RAG-1 §3: source evidence joins the BLM's answer here, never inside the BLM. Injected so tests can switch it. */
export type BehaviorRouteDeps = { ragEnabled: () => boolean; evidenceIndex: () => EvidenceIndex };
const DEFAULT_DEPS: BehaviorRouteDeps = { ragEnabled: () => isRagEvidenceEnabled(), evidenceIndex: defaultEvidenceIndex };

/**
 * Evidence for the recommended ideas, or null on any failure, including an index that can't be opened: the response
 * then carries none (RAG-1 §2.1).
 */
async function evidenceOrNull(
  openIndex: () => EvidenceIndex,
  recommendations: readonly RankedIntervention[],
): Promise<EvidenceSet | null> {
  try {
    const evidence = await evidenceForRecommendations(openIndex(), recommendations);
    if (!evidence) {
      recordBehaviorPipelineEvidenceMissing(recommendations.length);
      return null;
    }
    const missingCount = Object.values(evidence.byIntervention).filter((entry) => entry.rule === "E3").length;
    recordBehaviorPipelineEvidenceMissing(missingCount);
    return evidence;
  } catch (err) {
    recordBehaviorPipelineEvidenceMissing(recommendations.length);
    logger.warn(
      { err: err instanceof Error ? err.message : String(err), event_type: "rag_evidence_failed" },
      "source evidence failed; recommendations returned without it",
    );
    return null;
  }
}

export function registerBehaviorRoutes(app: Express, deps: BehaviorRouteDeps = DEFAULT_DEPS): void {
  const refreshCarePlanInventory = async (): Promise<void> => {
    try {
      setBehaviorCarePlanItemsCurrent(await storage.countCarePlanItems());
    } catch {
      // The inventory gauge remains absent until storage can be sampled successfully.
    }
  };
  void refreshCarePlanInventory();
  // —— Behavior events (ABC/FBA logging) ——
  app.get(api.behaviorEvents.list.path, behaviorReadRateLimit, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.behaviorEvents.list.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

    const limit = parsed?.success ? parsed.data?.limit : undefined;
    const offset = parsed?.success ? parsed.data?.offset : undefined;
    const severity = parsed?.success ? parsed.data?.severity : undefined;
    const events = await storage.listBehaviorEvents(childId, { limit, offset, severity });
    res.json(excludeVerificationFromCaregiverFeed(events));
  });

  app.post(api.behaviorEvents.create.path, behaviorAbcWriteLimit, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      if (!requireCaregiver(req, res)) return;
      const input = api.behaviorEvents.create.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      // Reserved blm-verify tags exclude an event from crisis/adaptive delivery and the ordinary
      // feed, so only the verifier harness may set them; strip them from everyone else.
      const contextTags = normalizeTagsForStorage(input.contextTags ?? []).filter(
        (tag) => req.blmVerificationContext === true || !isBlmVerificationTag(tag),
      );
      const row = await storage.createBehaviorEvent({
        ...input,
        childId,
        contextTags,
        notes: input.notes ?? null,
        occurredAt: input.occurredAt as any,
      });

      // Verification-tagged events must not drive adaptive UI or crisis delivery.
      if (!isBlmVerificationEvent(row)) {
        try {
          // 2026-10-28: only a recent moment drives the live tablet (docs/ADAPTIVE_UI_NOTES.md). An older entry still
          // counts for patterns, but it must not push the child's current session into sensory overload.
          const recentEnough = Date.now() - new Date(row.occurredAt as Date).getTime() <= LIVE_ADAPTIVE_WINDOW_MS;
          if (recentEnough && behaviorEventInScope(row, { kind: "intensity_episode" })) {
            const tags = new Set((row.contextTags ?? []) as string[]);
            const channel = tags.has("noise") ? "sound" : tags.has("sensory") ? "visual" : "sound";
            const intensity =
              row.severity === "high" ? 0.85 : row.severity === "low" ? 0.35 : 0.6;

            await applyAdaptiveEvent(storage, {
              eventId: `abc-${row.id}-sensory`,
              childId,
              schemaVersion: 1,
              origin: "caregiver",
              eventType: "SENSORY_OVERLOAD_DETECTED",
              payload: { channel, intensity },
            });
          }
        } catch (e) {
          console.error("[behavior-events] adaptive update failed (non-fatal)", e);
        }

        runCrisisEvaluationForChildWithDelivery(storage, childId, "abc_ingest").catch((e) =>
          console.error("[behavior-events] crisis evaluation failed (non-fatal)", e),
        );
      }

      await invalidatePipelineCache(childId).catch(() => undefined);

      res.status(201).json(row);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      console.error("[behavior-events]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.behaviorEvents.patterns.path, behaviorReadRateLimit, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.behaviorEvents.patterns.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const windowDays = parsed?.success ? parsed.data?.windowDays ?? 28 : 28;
      const { behaviorEvents: behaviorEventsList, tabletEvents: tabletEventsList } =
        await loadBehaviorEventsForWindow(storage, childId, windowDays);

      const summary = computeBehaviorPatterns({
        childId,
        behaviorEvents: behaviorEventsList,
        tabletEvents: tabletEventsList,
        windowDays,
      });
      res.json(summary);
    } catch (err) {
      console.error("[behavior-events/patterns]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.behaviorEvents.export.path, behaviorReadRateLimit, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.behaviorEvents.export.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const windowDays = parsed?.success ? parsed.data?.windowDays ?? 28 : 28;
      const now = new Date();
      const since = addDays(now, -windowDays);
      const [windowed, carePlanItemsList, completions, snapshots] = await Promise.all([
        loadBehaviorEventsForWindow(storage, childId, windowDays, now),
        storage.listCarePlanItems(childId),
        storage.getCompletionsSince(childId, since),
        storage.listOutcomeSnapshots(childId, 100),
      ]);

      res.json({
        exportedAt: now.toISOString(),
        childId,
        windowDays,
        behaviorEvents: windowed.behaviorEvents,
        carePlanItems: carePlanItemsList,
        interventionCompletions: completions,
        outcomeSnapshots: snapshots,
      });
    } catch (err) {
      console.error("[behavior/export]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.behaviorRecommendations.get.path, behaviorReadRateLimit, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.behaviorRecommendations.get.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (
        !(await assertChildAccess(req, res, storage, childProfile.userId, childId, "read"))
      ) {
        return;
      }

      const windowDays = parsed?.success ? parsed.data?.windowDays ?? 28 : 28;
      const includeTrace = parsed?.success && parsed.data?.trace === "1";
      const recommendations = await loadBehaviorRecommendations(storage, childId, windowDays, {
        includeEngineTrace: includeTrace,
      });
      const evidence = deps.ragEnabled()
        ? await evidenceOrNull(deps.evidenceIndex, recommendations.recommendations)
        : null;
      recordBehaviorRecommendationLifecycle(
        "presented",
        presentedRecommendationCount(recommendations.recommendations),
      );
      res.json(evidence ? { ...recommendations, evidence } : recommendations);
    } catch (err) {
      console.error("[behavior/recommendations]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.behaviorRecommendations.dismiss.path, behaviorAbcWriteLimit, async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (!requireCaregiver(req, res)) return;
    const parsed = api.behaviorRecommendations.dismiss.input.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
    }
    const childProfile = await storage.getChildProfile(parsed.data.childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
    recordBehaviorRecommendationLifecycle("dismissed");
    return res.json({ ok: true as const });
  });

  app.get(api.behaviorJourney.get.path, behaviorReadRateLimit, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.behaviorJourney.get.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({
          message: parsed.error.errors[0]?.message ?? "Invalid query",
        });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (
        !(await assertChildAccess(req, res, storage, childProfile.userId, childId, "read"))
      ) {
        return;
      }

      const windowDays = parsed?.success ? (parsed.data?.windowDays ?? 28) : 28;
      const result = await assessLearnerJourney(storage, childId, { windowDays });
      res.json(result);
    } catch (err) {
      console.error("[behavior/journey]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.learnerProfile.get.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.learnerProfile.get.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const row = await storage.getLearnerProfile(childId);
      res.json(row ?? null);
    } catch (err) {
      console.error("[behavior/learner-profile]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.put(api.learnerProfile.upsert.path, behaviorAbcWriteLimit, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      if (!requireCaregiver(req, res)) return;
      const input = api.learnerProfile.upsert.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const { childId: _ignored, ...profileFields } = input;
      const row = await storage.upsertLearnerProfile(childId, profileFields);

      try {
        await reconcileAdaptiveBaseline(storage, childId, "caregiver");
      } catch (e) {
        console.error("[behavior/learner-profile] adaptive reconcile failed (non-fatal)", e);
      }

      await invalidatePipelineCache(childId).catch(() => undefined);

      res.json(row);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      console.error("[behavior/learner-profile]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  // —— Phase 3: care plan binding + completion + outcomes ——
  app.post(api.carePlanApplyRecommendations.path, behaviorAbcWriteLimit, async (req, res) => {
    let applyFailureRecorded = false;
    const recordApplyFailure = () => {
      if (applyFailureRecorded) return;
      applyFailureRecorded = true;
      recordBehaviorRecommendationLifecycle("apply_failed");
    };
    try {
      if (!requireAuth(req, res)) return;
      if (!requireCaregiver(req, res)) return;
      const parsed = applyRecommendationsBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
      }

      const childId = await resolveRequestedChildId(req, parsed.data.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const windowDays = 28;
      const recs = await loadBehaviorRecommendations(storage, childId, windowDays);

      if (recs.recommendations.length === 0) {
        // The parent saw ideas that are no longer recommended (BLM-D-01).
        if (parsed.data.interventionIds) {
          recordApplyFailure();
          return res.status(409).json({ message: "RECOMMENDATIONS_CHANGED" });
        }
        const existing = await storage.listCarePlanItems(childId);
        return res.json(
          applyRecommendationsResponseSchema.parse({
            schemaVersion: VERSION_APPLY_RECS,
            childId,
            appliedAt: new Date().toISOString(),
            inserted: [],
            skipped: [],
            carePlanItemCount: existing.length,
          }),
        );
      }

      // BLM-D-01 / ARC-02: apply exactly what the parent saw; refuse when the recommendations changed since.
      let selectedRanks = parsed.data.recommendationRanks;
      // A repeated id is one selection (a repeated rank would otherwise fail as DUPLICATE_RANK).
      const requestedIds = parsed.data.interventionIds ? Array.from(new Set(parsed.data.interventionIds)) : undefined;
      if (requestedIds) {
        const rankById = new Map(recs.recommendations.map((r) => [r.interventionId, r.rank]));
        if (requestedIds.some((id) => !rankById.has(id))) {
          recordApplyFailure();
          return res.status(409).json({ message: "RECOMMENDATIONS_CHANGED" });
        }
        selectedRanks = requestedIds.map((id) => rankById.get(id) as number);
      }

      const existingItems = await storage.listCarePlanItems(childId);
      const patchResult = carePlanPatchFromRecommendations(
        recs.recommendations,
        existingItems.map(toCarePlanItemSnapshot),
        { selectedRanks },
      );

      if (!patchResult.ok) {
        recordApplyFailure();
        return res.status(400).json({ message: patchResult.error.code });
      }

      const severityCounts =
        recs.metricsDigest.severityCounts ??
        ({ low: 0, medium: 0, high: 0 } as const);

      // C-2 F2: the gate decides with this child's live context; the care plan gets only what it allows.
      const gateCtx = await instructionalContextForChild(storage, childProfile);
      const chosen = patchResult.value.append.map((item) => ({ ...item, interventionId: item.interventionId as InterventionId }));
      const { allowed, refused } = splitByGate(chosen, gateCtx);
      const refusedSkips = refused.map(({ item, decision }) => ({
        interventionId: item.interventionId,
        reason: "gate_refused" as const,
        message: `Not added: the safety check did not allow it right now (${decision.reason}).`,
      }));

      let inserted: import("@shared/schema").CarePlanItem[] = [];
      if (allowed.length > 0) {
        const auditResult = await applyRecommendationsWithAudit(storage, {
          childId,
          items: allowed,
          snapshot: {
            windowDays,
            patternIds: recs.patterns.map((p) => p.patternId),
            severityCounts,
            abcEventCount: recs.metricsDigest.abcEventCount,
            recommendationIds: recs.recommendations.map((r) => r.interventionId),
            adherence7d: null,
            rulesetVersion: recs.rulesetVersion ?? RULESET_VERSION,
          },
          idempotencyKey: buildRecommendationsIdempotencyKey(
            childId,
            recs,
            parsed.data.idempotencyKey,
          ),
        });

        if (!auditResult.ok) {
          if (auditResult.reason === "duplicate") {
            recordBehaviorRecommendationLifecycle("duplicate");
            return res.status(409).json({ message: "Duplicate idempotency key" });
          }
          recordApplyFailure();
          throw auditResult.error;
        }
        inserted = auditResult.inserted;
      }
      // Every choice is logged through commit(), allowed or refused (ADR-004).
      if (chosen.length > 0) {
        await commitCarePlanChoices(storage, gateCtx, chosen);
      }

      recordBehaviorRecommendationLifecycle("accepted", chosen.length);
      recordBehaviorRecommendationLifecycle("saved", inserted.length);
      recordBehaviorCarePlanChange("created", inserted.length);
      await refreshCarePlanInventory();

      return res.json(
        applyRecommendationsResponseSchema.parse({
          schemaVersion: VERSION_APPLY_RECS,
          childId,
          appliedAt: new Date().toISOString(),
          inserted: inserted.map((r) => ({
            id: r.id,
            interventionId: r.interventionId!,
            goalText: r.goalText,
            sourceRuleId: r.sourceRuleId!,
            reviewDate: toISODate(new Date(r.reviewDate as Date)),
          })),
          skipped: [...patchResult.value.skip, ...refusedSkips],
          carePlanItemCount: existingItems.length + inserted.length,
        }),
      );
    } catch (err) {
      recordApplyFailure();
      console.error("[care-plan/apply-recommendations]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.behaviorInterventionComplete.path, behaviorAbcWriteLimit, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      if (!requireCaregiver(req, res)) return;
      const parsed = interventionCompleteBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
      }

      const childId = await resolveRequestedChildId(req, parsed.data.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      if (!interventionIdSchema.safeParse(parsed.data.interventionId).success) {
        return res.status(422).json({ message: "Unknown interventionId" });
      }

      const completedAt = parsed.data.completedAt ? new Date(parsed.data.completedAt) : new Date();
      if (completedAt.getTime() > Date.now() + 60_000) {
        return res.status(400).json({ message: "completedAt must not be in the future" });
      }

      const carePlanItems = await storage.listCarePlanItems(childId);
      if (parsed.data.carePlanItemId !== undefined) {
        if (!carePlanItems.some((i) => i.id === parsed.data.carePlanItemId)) {
          return res.status(403).json({ message: "carePlanItemId does not belong to this child" });
        }
      }
      const belongsToCurrentPlan = carePlanItems.some(
        (item) =>
          item.id === parsed.data.carePlanItemId ||
          (parsed.data.carePlanItemId === undefined && item.interventionId === parsed.data.interventionId),
      );

      // READY-1 §1: the idea rests for its cooldown after Done; a second Done in that time is the same completion.
      const matchingRules = Object.values(PATTERN_INTERVENTION_MAP)
        .flat()
        .filter((r) => r.interventionId === parsed.data.interventionId);
      const maxCooldownHours = matchingRules.reduce((max, r) => Math.max(max, r.cooldownHours), 0);
      const restMs = Math.max(maxCooldownHours * 3_600_000, DOUBLE_DONE_WINDOW_MS);
      const { completion, duplicate: isDuplicate } = await storage.recordInterventionCompletionOnce(
        childId,
        {
          interventionId: parsed.data.interventionId,
          completedAt,
          source: parsed.data.source,
          carePlanItemId: parsed.data.carePlanItemId ?? null,
          notes: parsed.data.notes ?? null,
        },
        restMs,
      );

      if (!isDuplicate) {
        try {
          await applyInterventionAdaptiveEffects(storage, childId, parsed.data.interventionId, {
            reconcileAdaptiveBaseline,
            applyAdaptiveEvent,
          });
        } catch (e) {
          console.error("[behavior/interventions/complete] adaptive bridge failed (non-fatal)", e);
        }
        await invalidatePipelineCache(childId).catch(() => undefined);
      }

      const recordedAt = new Date(completion.completedAt as Date);
      recordBehaviorCarePlanCompletion({
        membership: belongsToCurrentPlan ? "saved" : "unsaved",
        duplicate: isDuplicate,
      });
      if (belongsToCurrentPlan && !isDuplicate) recordBehaviorCarePlanTriedRecently();
      const cooldownExpiresAt =
        maxCooldownHours > 0
          ? new Date(recordedAt.getTime() + maxCooldownHours * 3_600_000).toISOString()
          : undefined;

      return res.json(
        interventionCompleteResponseSchema.parse({
          schemaVersion: VERSION_COMPLETE,
          completionId: completion.id,
          interventionId: parsed.data.interventionId,
          childId,
          completedAt: new Date(completion.completedAt as Date).toISOString(),
          source: completion.source as "manual" | "inferred",
          isDuplicate,
          affectsRecommendations: matchingRules.length > 0,
          cooldownExpiresAt,
        }),
      );
    } catch (err) {
      console.error("[behavior/interventions/complete]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.behaviorOutcomes.get.path, behaviorReadRateLimit, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const parsed = outcomesQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }

      const childId = await resolveRequestedChildId(req, parsed.data.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const windowDays = parsed.data.windowDays;
      const now = new Date();
      const since7d = addDays(now, -7);

      const [windowed, completions7d, lastCompletions] = await Promise.all([
        loadBehaviorEventsForWindow(storage, childId, windowDays, now),
        storage.getCompletionsSince(childId, since7d),
        storage.getLastCompletionsByChild(childId),
      ]);
      const { behaviorEvents: abcEvents, tabletEvents } = windowed;

      const recs = await loadBehaviorRecommendations(storage, childId, windowDays);

      const adherence7d = computeAdherence7d(
        completions7d.map((c) => ({
          interventionId: c.interventionId,
          completedAt: new Date(c.completedAt as Date),
        })),
        recs.recommendations,
      );

      const frequencyTrend = computeFrequencyTrend(
        abcEvents.map((e) => ({
          occurredAt: new Date(e.occurredAt as Date),
          severity: e.severity as "low" | "medium" | "high",
        })),
        now,
        4,
      );

      const regulationTrend = computeRegulationTrend(
        tabletEvents.map((e) => ({
          occurredAt: new Date(e.occurredAt as Date),
          eventType: e.eventType,
        })),
        now,
        4,
      );

      const escalatedInterventionIds = recs.recommendations
        .filter((r) => !lastCompletions[r.interventionId])
        .map((r) => r.interventionId)
        .filter((id) => interventionIdSchema.safeParse(id).success) as Array<
        z.infer<typeof interventionIdSchema>
      >;

      return res.json(
        outcomeResponseSchema.parse({
          schemaVersion: VERSION_OUTCOMES,
          childId,
          windowDays,
          computedAt: now.toISOString(),
          adherence7d: {
            completedCount: adherence7d.completedCount,
            recommendedCount: adherence7d.recommendedCount,
            rate: adherence7d.rate,
            byIntervention: Object.fromEntries(
              Object.entries(adherence7d.byIntervention).map(([id, v]) => [
                id,
                {
                  ...v,
                  lastCompletedAt: v.lastCompletedAt?.toISOString() ?? null,
                },
              ]),
            ),
            dataQualityNote: adherence7d.dataQualityNote,
          },
          frequencyTrend,
          regulationTrend,
          recentCompletions: completions7d
            .sort((a, b) => new Date(b.completedAt as Date).getTime() - new Date(a.completedAt as Date).getTime())
            .slice(0, 20)
            .map((c) => ({
              completionId: c.id,
              interventionId: c.interventionId,
              title: INTERVENTION_CATALOG[c.interventionId as keyof typeof INTERVENTION_CATALOG]?.title ?? c.interventionId,
              completedAt: new Date(c.completedAt as Date).toISOString(),
              source: c.source as "manual" | "inferred",
            })),
          activePatternCount: recs.patterns.length,
          escalatedInterventionIds,
        }),
      );
    } catch (err) {
      console.error("[behavior/outcomes]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  // —— Care plan items (optional) ——
  app.get(api.carePlanItems.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;

    const parsed = api.carePlanItems.list.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }

    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

    const items = await storage.listCarePlanItems(childId);
    await refreshCarePlanInventory();
    res.json(items);
  });

  app.post(api.carePlanItems.replace.path, behaviorAbcWriteLimit, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      if (!requireCaregiver(req, res)) return;
      const input = api.carePlanItems.replace.input.parse(req.body);

      const childProfile = await storage.getChildProfile(input.childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const priorItems = await storage.listCarePlanItems(input.childId);
      const itemsWithChildId = input.items.map((item) => ({ ...item, childId: input.childId }));
      const saved = await storage.replaceCarePlanItems(input.childId, itemsWithChildId, {
        actorUserId: req.sessionUser.id,
      });
      const changes = carePlanChangeCounts(priorItems, saved);
      recordBehaviorCarePlanChange("updated", changes.updated);
      recordBehaviorCarePlanChange("created", changes.created);
      recordBehaviorCarePlanChange("removed", changes.removed);
      await refreshCarePlanInventory();
      await invalidatePipelineCache(input.childId).catch(() => undefined);
      res.status(201).json(saved);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      console.error("[care-plan-items]", err);
      // SEC-09: never return internal error text on a 5xx.
      res.status(500).json({ message: clientErrorMessage(500, err instanceof Error ? err : undefined) });
    }
  });

}
