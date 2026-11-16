import type { BehaviorEvent, CarePlanItem, TabletEvent } from "@shared/schema";
import { addDays } from "@shared/behavior/primitives";
import { toMs } from "@shared/behavior/normalize";
import type { InterventionId } from "@shared/behavior/interventionCatalog";
import type { BehaviorRecommendations } from "@shared/behavior/recommendations";
import type { PipelineLoadMeta } from "@shared/behavior/engine/types";
import { behaviorPatternIdSchema } from "@shared/behavior/patternTaxonomy";
import { filterOutBlmVerificationEvents } from "@shared/behavior/blmVerification";
import {
  runBehaviorPipelineCached,
  pipelineResultToRecommendations,
  invalidatePipelineCache,
} from "./behaviorPipelineCache";
import { buildRecommendationsIdempotencyKey } from "./behaviorAuditService";
import { instructionalContextForChild } from "./instructionalContext";
import { gateRecommendations } from "./behaviorGate";
import type { RecommendationEngineContext } from "@shared/behavior/interventionRules";
import type { CarePlanEntry } from "@shared/behavior/engine/outcomeCalibration";
import type { LearnerProfile } from "@shared/behavior/journey/types";
import { isLearnerProfileComplete } from "@shared/behavior/learnerProfileSchema";
import type { IStorage } from "./storage";
import {
  getBehaviorPipelineMaxEvents,
  getBehaviorWindowLoaderMode,
} from "./behaviorSafetyFlags";
import {
  recordBehaviorShadowPatternDiff,
  recordBehaviorShadowRecommendationDiff,
} from "./observability/metrics";
import { annotate } from "@shared/rag/annotate";
import type { EvidenceIndex } from "./rag/evidenceIndex";
import { PostgresEvidenceIndex } from "./rag/evidenceIndex";
import { retrieveEvidence } from "./rag/retrieve";
import { isDatabaseConfigured } from "./storage/helpers";
import { isFeatureEnabled } from "@shared/featureRegistry";

const PIPELINE_PAGE_SIZE = 200;
/** The legacy loader reads the newest this many events of each kind. */
const LEGACY_LOAD_LIMIT = 200;

export type BehaviorLoadOptions = {
  /** Verifier-only: include `blm-verify` tagged ABC events in the pipeline input. */
  includeBlmVerification?: boolean;
};

async function loadLearnerProfileForPipeline(
  storage: IStorage,
  childId: number,
): Promise<LearnerProfile | null> {
  const row = await storage.getLearnerProfile(childId);
  if (!row) return null;
  return {
    childId,
    reinforcerCategories: row.reinforcerCategories,
    regulationStrategies: row.regulationStrategies,
    knownDifficultyContexts: row.knownDifficultyContexts,
    availableSettings: row.availableSettings,
    highAversionTriggers: row.highAversionTriggers,
    updatedAt: row.updatedAt,
  };
}

export function severityCountsFromAbcEvents(events: readonly BehaviorEvent[]): {
  low: number;
  medium: number;
  high: number;
} {
  const counts = { low: 0, medium: 0, high: 0 };
  for (const e of events) {
    if (e.severity === "low" || e.severity === "medium" || e.severity === "high") {
      counts[e.severity] += 1;
    }
  }
  return counts;
}

export function countCurrentWindowHighEvents(
  events: readonly BehaviorEvent[],
  windowDays: number,
  now: Date,
): number {
  const nowMs = now.getTime();
  const windowStartMs = addDays(now, -windowDays).getTime();
  return events.filter((event) => {
    const occurredAtMs = toMs(event.occurredAt);
    return event.severity === "high" && occurredAtMs != null && occurredAtMs >= windowStartMs && occurredAtMs <= nowMs;
  }).length;
}

export async function buildRecommendationEngineContext(
  storage: IStorage,
  childId: number,
  windowDays = 28,
  now = new Date(),
): Promise<RecommendationEngineContext> {
  const since = addDays(now, -windowDays);
  const [lastCompletions, completionsWindow, snapshots, carePlanItems] = await Promise.all([
    storage.getLastCompletionsByChild(childId),
    storage.getCompletionsSince(childId, since),
    storage.listOutcomeSnapshots(childId, 100),
    storage.listCarePlanItems(childId),
  ]);

  const completionCountsSince28d: Partial<Record<InterventionId, number>> = {};
  for (const row of completionsWindow) {
    const id = row.interventionId as InterventionId;
    completionCountsSince28d[id] = (completionCountsSince28d[id] ?? 0) + 1;
  }

  const recommendationCountsSince28d: Partial<Record<InterventionId, number>> = {};
  for (const snap of snapshots) {
    const at = new Date(snap.snapshotAt as Date);
    if (at < since) continue;
    for (const id of snap.recommendationIds ?? []) {
      const iid = id as InterventionId;
      recommendationCountsSince28d[iid] = (recommendationCountsSince28d[iid] ?? 0) + 1;
    }
  }

  return {
    lastCompletedAtByIntervention: Object.fromEntries(
      Object.entries(lastCompletions).map(([k, v]) => [k, v.toISOString()]),
    ),
    recommendationCountsSince28d,
    completionCountsSince28d,
    carePlanByIntervention: carePlanByIntervention(carePlanItems),
    now,
  };
}

/** C-2 §3.1: per-intervention feedback reads each intervention's own active care-plan item. */
function carePlanByIntervention(items: readonly CarePlanItem[]): Partial<Record<InterventionId, CarePlanEntry>> {
  return Object.fromEntries(
    items
      .filter((item) => item.status === "active" && item.interventionId)
      .map((item) => [
        item.interventionId as InterventionId,
        {
          appliedAt: new Date((item.appliedAt ?? item.createdAt) as Date).toISOString(),
          reviewDate: new Date(item.reviewDate as Date).toISOString(),
          goalText: item.goalText,
        },
      ]),
  );
}

async function paginateWindow<T extends { occurredAt: unknown; id: number }>(
  fetchPage: (cursor?: { occurredAt: Date; id: number }) => Promise<T[]>,
  cap: number,
  pageSize: number,
): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  let cursor: { occurredAt: Date; id: number } | undefined;
  let lastBatchLen = 0;
  while (rows.length < cap) {
    const batch = await fetchPage(cursor);
    lastBatchLen = batch.length;
    if (batch.length === 0) break;
    rows.push(...batch);
    const last = batch[batch.length - 1];
    cursor = { occurredAt: new Date(String(last.occurredAt)), id: last.id };
    if (batch.length < pageSize) break;
  }
  let truncated = rows.length > cap;
  if (rows.length > cap) {
    rows.length = cap;
  } else if (rows.length === cap && lastBatchLen >= pageSize && cursor) {
    const peek = await fetchPage(cursor);
    truncated = peek.length > 0;
  }
  return { rows, truncated };
}

/** Start of the range the pipeline reads: the window plus the equal prior half its trend metrics compare against. */
export function trendRangeStart(now: Date, windowDays: number): Date {
  return addDays(now, -2 * windowDays);
}

export async function loadPipelineEvents(
  storage: IStorage,
  childId: number,
  windowDays: number,
  now: Date,
  options?: { cap?: number; pageSize?: number; includeBlmVerification?: boolean },
): Promise<{
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
  loadMeta: PipelineLoadMeta;
}> {
  const cap = options?.cap ?? getBehaviorPipelineMaxEvents();
  const pageSize = options?.pageSize ?? PIPELINE_PAGE_SIZE;
  const since = addDays(now, -windowDays);
  const until = now;
  // M1 (docs/behavior/BLM_MEASUREMENT_FIXES.md): trend metrics compare the prior half [now-2w, now-w) with the
  // window, so load both. Paging is newest first, so a cap keeps the window ahead of the prior half. In-window counts
  // (loadMeta) stay on the window; window metrics exclude older rows (partitionEventsByWindow).
  const loadSince = trendRangeStart(now, windowDays);

  const [abcPage, tabletPage, abcInWindow, tabletInWindow] = await Promise.all([
    paginateWindow(
      (cursor) =>
        storage.listBehaviorEvents(childId, {
          since: loadSince,
          until,
          forPipeline: true,
          limit: pageSize,
          cursorOccurredAt: cursor?.occurredAt,
          cursorId: cursor?.id,
        }),
      cap,
      pageSize,
    ),
    paginateWindow(
      (cursor) =>
        storage.listTabletEvents(childId, {
          since: loadSince,
          until,
          forPipeline: true,
          limit: pageSize,
          cursorOccurredAt: cursor?.occurredAt,
          cursorId: cursor?.id,
        }),
      cap,
      pageSize,
    ),
    storage.countBehaviorEventsInWindow(childId, since, until),
    storage.countTabletEventsInWindow(childId, since, until),
  ]);

  const behaviorEvents = options?.includeBlmVerification
    ? abcPage.rows
    : filterOutBlmVerificationEvents(abcPage.rows);

  const eventsTruncated = abcPage.truncated || tabletPage.truncated;
  return {
    behaviorEvents,
    tabletEvents: tabletPage.rows,
    loadMeta: {
      eventsTruncated,
      eventsLoadedAbc: behaviorEvents.length,
      eventsInWindowAbc: abcInWindow,
      eventsLoadedTablet: tabletPage.rows.length,
      eventsInWindowTablet: tabletInWindow,
      includeBlmVerification: options?.includeBlmVerification === true,
    },
  };
}

export async function loadBehaviorEventsForWindow(
  storage: IStorage,
  childId: number,
  windowDays: number,
  now = new Date(),
  options?: BehaviorLoadOptions,
): Promise<{
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
  loadMeta?: PipelineLoadMeta;
}> {
  const mode = getBehaviorWindowLoaderMode();
  if (mode === "legacy") {
    return loadLegacyEvents(storage, childId, windowDays, now, options);
  }
  const windowed = await loadPipelineEvents(storage, childId, windowDays, now, options);
  return {
    behaviorEvents: windowed.behaviorEvents,
    tabletEvents: windowed.tabletEvents,
    loadMeta: windowed.loadMeta,
  };
}

/**
 * The default loader (`BEHAVIOR_WINDOW_LOADER=legacy`): the newest 200 of each kind. READY-1: its metadata states how
 * many events the window really holds and flags truncation, so a result built on a slice says so (EVENTS_TRUNCATED).
 * Before, it reported the 200 it loaded as the whole window.
 */
async function loadLegacyEvents(
  storage: IStorage,
  childId: number,
  windowDays: number,
  now: Date,
  options?: BehaviorLoadOptions,
) {
  const since = addDays(now, -windowDays);
  const trendSince = trendRangeStart(now, windowDays);
  const [behaviorEventsRaw, tabletEvents, abcInWindow, tabletInWindow, abcInTrend, tabletInTrend] = await Promise.all([
    storage.listBehaviorEvents(childId, { limit: LEGACY_LOAD_LIMIT, offset: 0 }),
    storage.listTabletEvents(childId, { limit: LEGACY_LOAD_LIMIT, offset: 0 }),
    storage.countBehaviorEventsInWindow(childId, since, now),
    storage.countTabletEventsInWindow(childId, since, now),
    storage.countBehaviorEventsInWindow(childId, trendSince, now),
    storage.countTabletEventsInWindow(childId, trendSince, now),
  ]);
  const behaviorEvents = options?.includeBlmVerification
    ? behaviorEventsRaw
    : filterOutBlmVerificationEvents(behaviorEventsRaw);
  return {
    behaviorEvents,
    tabletEvents,
    loadMeta: {
      // M1: the latest-200 read can cut the prior trend half as well as the window; report either.
      eventsTruncated: abcInTrend > behaviorEventsRaw.length || tabletInTrend > tabletEvents.length,
      eventsLoadedAbc: behaviorEvents.length,
      eventsInWindowAbc: abcInWindow,
      eventsLoadedTablet: tabletEvents.length,
      eventsInWindowTablet: tabletInWindow,
      includeBlmVerification: options?.includeBlmVerification === true,
    },
  };
}

function top3Ids(recs: BehaviorRecommendations): string[] {
  return recs.recommendations.slice(0, 3).map((r) => r.interventionId);
}

/**
 * Adds reviewed source passages after the deterministic BLM and safety gate have finished.
 * Retrieval failure leaves the original response untouched, so evidence can never change a decision.
 */
export async function attachPublishedEvidence(
  recommendations: BehaviorRecommendations,
  index: EvidenceIndex = new PostgresEvidenceIndex(),
): Promise<BehaviorRecommendations> {
  if (recommendations.recommendations.length === 0) return recommendations;
  const queries = recommendations.recommendations.map((recommendation) => ({
    interventionId: recommendation.interventionId,
    patternIds: recommendation.triggeredByPatterns.flatMap((patternId) => {
      const parsed = behaviorPatternIdSchema.safeParse(patternId);
      return parsed.success ? [parsed.data] : [];
    }),
    focus: "recommendation" as const,
  }));
  const retrieved = await retrieveEvidence(index, queries);
  if (retrieved == null) return recommendations;
  const interventionIds = recommendations.recommendations.map((recommendation) => recommendation.interventionId);
  return { ...recommendations, evidence: annotate(interventionIds, retrieved) };
}

export async function loadBehaviorRecommendations(
  storage: IStorage,
  childId: number,
  windowDays = 28,
  options?: {
    includeEngineTrace?: boolean;
    applyOutcomeFeedback?: boolean;
    usePatternRegistry?: boolean;
    includeBlmVerification?: boolean;
  },
): Promise<BehaviorRecommendations> {
  const now = new Date();
  const engineContext = await buildRecommendationEngineContext(storage, childId, windowDays, now);
  const child = await storage.getChildProfile(childId);
  const behaviorDataRevision = child?.behaviorDataRevision ?? 0;
  const learnerProfile = await loadLearnerProfileForPipeline(storage, childId);
  const snapshots = await storage.listOutcomeSnapshots(childId, 2);
  const mode = getBehaviorWindowLoaderMode();
  const gateCtx = await instructionalContextForChild(storage, child ?? { id: childId, complexityLevel: 1, instructionalPilotOptIn: false });
  const loadOpts: BehaviorLoadOptions = {
    includeBlmVerification: options?.includeBlmVerification === true,
  };

  const run = async (
    behaviorEvents: BehaviorEvent[],
    tabletEvents: TabletEvent[],
    loadMeta?: PipelineLoadMeta,
  ) => {
    const currentHigh = countCurrentWindowHighEvents(behaviorEvents, windowDays, now);
    const pipelineResult = await runBehaviorPipelineCached({
      childId,
      behaviorEvents,
      tabletEvents,
      windowDays,
      now,
      engineContext,
      learnerProfile,
      inferenceRulesPhase4b: isLearnerProfileComplete(learnerProfile),
      applyOutcomeFeedback: options?.applyOutcomeFeedback ?? true,
      usePatternRegistry: options?.usePatternRegistry ?? true,
      behaviorDataRevision,
      loadMeta,
      outcomeContext: {
        priorSnapshotHighCount: snapshots[1]?.severityCounts?.high,
        currentHighCount: currentHigh,
      },
    });
    // C-2 F2: the gate's decision for this child (live flags, opt-in), not B6's child-free one.
    return gateRecommendations(pipelineResultToRecommendations(pipelineResult, options?.includeEngineTrace), gateCtx);
  };

  const withEvidence = async (recommendations: BehaviorRecommendations) =>
    isDatabaseConfigured && isFeatureEnabled("ragEvidence", process.env)
      ? attachPublishedEvidence(recommendations)
      : recommendations;

  if (mode === "legacy") {
    const legacy = await loadLegacyEvents(storage, childId, windowDays, now, loadOpts);
    return withEvidence(await run(legacy.behaviorEvents, legacy.tabletEvents, legacy.loadMeta));
  }

  const windowed = await loadPipelineEvents(storage, childId, windowDays, now, loadOpts);

  if (mode === "shadow") {
    const legacy = await loadLegacyEvents(storage, childId, windowDays, now, loadOpts);
    const [served, shadow] = await Promise.all([
      run(legacy.behaviorEvents, legacy.tabletEvents, legacy.loadMeta),
      run(windowed.behaviorEvents, windowed.tabletEvents, windowed.loadMeta),
    ]);
    const servedPatterns = new Set(served.patterns.map((p) => p.patternId));
    const shadowPatterns = new Set(shadow.patterns.map((p) => p.patternId));
    if (
      servedPatterns.size !== shadowPatterns.size ||
      [...servedPatterns].some((id) => !shadowPatterns.has(id))
    ) {
      recordBehaviorShadowPatternDiff();
    }
    if (top3Ids(served).join(",") !== top3Ids(shadow).join(",")) {
      recordBehaviorShadowRecommendationDiff();
    }
    return withEvidence(served);
  }

  return withEvidence(await run(windowed.behaviorEvents, windowed.tabletEvents, windowed.loadMeta));
}

export { buildRecommendationsIdempotencyKey, invalidatePipelineCache };
