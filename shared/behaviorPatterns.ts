import { z } from "zod";
import type { BehaviorEvent, TabletEvent } from "./schema";
import { analyzeChild } from "./behavior/analytics";
import { behaviorEventInScope } from "./behavior/severityScope";
import { patternsToLegacyInsights } from "./behavior/patternDetection";
import { behaviorPatternIdSchema } from "./behavior/patternTaxonomy";
import { detectedPatternSchema } from "./behavior/patternTaxonomy";
import { inferenceSchema } from "./behavior/analytics/types";
import { skippedEventSchema } from "./behavior/analytics/skippedEventSchema";
import { normalizeLabel, displayLabel, toMs } from "./behavior/normalize";
import {
  evaluateMeasurementQuality,
  measurementQualitySchema,
} from "./behavior/engine/measurementQuality";
import type { PipelineLoadMeta } from "./behavior/engine/types";
import { computePromptLevelDistribution } from "./behavior/inferenceEngine";

export const behaviorPatternInsightSchema = z.object({
  id: behaviorPatternIdSchema,
  patternId: behaviorPatternIdSchema,
  category: z.enum(["trigger_loop", "severity_trend", "regulation", "engagement", "context", "data_quality"]),
  title: z.string(),
  summary: z.string(),
  severity: z.enum(["info", "watch", "action"]),
  evidence: detectedPatternSchema.shape.evidence,
});

export const recoveryStatsSummarySchema = z.object({
  recoveryRate: z.number(),
  medianRecoveryMs: z.number().nullable(),
  unrecoveredCount: z.number(),
  recoveryConfidence: z.enum(["low", "medium", "high"]).nullable(),
  recoveryConfidenceRuleId: z.string().nullable().optional(),
  recoveryConfidenceRationale: z.string().nullable().optional(),
});

export const behaviorPatternSummarySchema = z.object({
  childId: z.number().int().positive(),
  computedAt: z.string().datetime(),
  windowDays: z.number().int().positive(),
  abcEventCount: z.number().int().nonnegative(),
  tabletEventCount: z.number().int().nonnegative(),
  severityCounts: z.object({
    low: z.number().int().nonnegative(),
    medium: z.number().int().nonnegative(),
    high: z.number().int().nonnegative(),
  }),
  weeklyAbcTrend: z.array(
    z.object({
      weekLabel: z.string(),
      count: z.number().int().nonnegative(),
      highCount: z.number().int().nonnegative(),
    }),
  ),
  topAntecedents: z.array(z.object({ label: z.string(), count: z.number().int().positive() })),
  topBehaviors: z.array(z.object({ label: z.string(), count: z.number().int().positive() })),
  triggerLoops: z.array(
    z.object({
      antecedent: z.string(),
      behavior: z.string(),
      count: z.number().int().positive(),
    }),
  ),
  topContextTags: z.array(
    z.object({
      tag: z.string(),
      count: z.number().int().positive(),
      highSeverityCount: z.number().int().nonnegative(),
    }),
  ),
  tabletEngagement: z.object({
    communicationTaps: z.number().int().nonnegative(),
    promptCompletions: z.number().int().nonnegative(),
    regulationRequests: z.number().int().nonnegative(),
    avgCommunicationsPerDay: z.number().nonnegative().nullable(),
  }),
  recoveryMinutesMedian: z.number().nonnegative().nullable(),
  recoveryStats: recoveryStatsSummarySchema.nullable().optional(),
  detectedPatterns: z.array(detectedPatternSchema),
  insights: z.array(behaviorPatternInsightSchema),
  inferences: z.array(inferenceSchema).optional(),
  skippedEvents: z.array(skippedEventSchema).optional(),
  warnings: z.array(z.string()).optional(),
  measurementQuality: measurementQualitySchema,
});

export type BehaviorPatternInsight = z.infer<typeof behaviorPatternInsightSchema>;
export type BehaviorPatternSummary = z.infer<typeof behaviorPatternSummarySchema>;

const DEFAULT_WINDOW_DAYS = 28;
const MS_DAY = 24 * 60 * 60 * 1000;

function countByLabel(values: string[], limit = 5): Array<{ label: string; count: number }> {
  const map = new Map<string, { label: string; count: number }>();
  for (const raw of values) {
    const norm = normalizeLabel(raw);
    if (!norm) continue;
    const existing = map.get(norm);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(norm, { label: displayLabel(raw), count: 1 });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, limit);
}

function weekBuckets(windowDays: number, nowMs: number): Array<{ label: string; startMs: number; endMs: number }> {
  const weeks = Math.max(1, Math.ceil(windowDays / 7));
  const buckets: Array<{ label: string; startMs: number; endMs: number }> = [];
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const endMs = nowMs - i * 7 * MS_DAY;
    const startMs = endMs - 7 * MS_DAY;
    buckets.push({ label: `W${weeks - i}`, startMs, endMs });
  }
  return buckets;
}

function inWindow(ms: number | null, startMs: number, endMs: number): boolean {
  if (ms == null) return false;
  return ms >= startMs && ms < endMs;
}

function legacyInsightsFromPatterns(
  patterns: z.infer<typeof detectedPatternSchema>[],
): BehaviorPatternInsight[] {
  return patternsToLegacyInsights(patterns);
}

export function computeBehaviorPatterns(input: {
  childId: number;
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
  windowDays?: number;
  now?: Date;
  loadMeta?: PipelineLoadMeta;
}): BehaviorPatternSummary {
  const windowDays = input.windowDays ?? DEFAULT_WINDOW_DAYS;
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const windowStartMs = nowMs - windowDays * MS_DAY;
  const { interventionEvents, quality: measurementQuality } =
    evaluateMeasurementQuality({
      behaviorEvents: input.behaviorEvents,
      loadMeta: input.loadMeta,
      windowStartMs,
      windowEndMs: nowMs,
      promptLevelObservations: computePromptLevelDistribution(
        input.tabletEvents,
        windowStartMs,
        nowMs,
      ),
    });
  const shouldAbstain = measurementQuality.status === "abstained";

  const result = analyzeChild({
    childId: input.childId,
    behaviorEvents: interventionEvents,
    tabletEvents: input.tabletEvents,
    windowDays,
    now,
  });

  const abcInWindow = interventionEvents.filter((e) => {
    const ms = toMs(e.occurredAt);
    return ms != null && ms >= windowStartMs && ms <= nowMs;
  });

  const tabletInWindow = input.tabletEvents.filter((e) => {
    const ms = toMs(e.occurredAt);
    return ms != null && ms >= windowStartMs && ms <= nowMs;
  });

  const severityCounts = { low: 0, medium: 0, high: 0 };
  for (const event of abcInWindow) {
    if (event.severity === "low" || event.severity === "medium" || event.severity === "high") {
      severityCounts[event.severity] += 1;
    }
  }

  const weeklyAbcTrend = weekBuckets(windowDays, nowMs).map((bucket) => {
    const inBucket = abcInWindow.filter((e) => inWindow(toMs(e.occurredAt), bucket.startMs, bucket.endMs));
    return {
      weekLabel: bucket.label,
      count: inBucket.length,
      highCount: inBucket.filter((e) => behaviorEventInScope(e, { kind: "high_severity_only" })).length,
    };
  });

  const metrics = result.metrics;
  const insights = legacyInsightsFromPatterns(result.insights);

  return behaviorPatternSummarySchema.parse({
    childId: input.childId,
    computedAt: now.toISOString(),
    windowDays,
    abcEventCount: abcInWindow.length,
    tabletEventCount: tabletInWindow.length,
    severityCounts,
    weeklyAbcTrend,
    topAntecedents: countByLabel(abcInWindow.map((e) => e.antecedent)),
    topBehaviors: countByLabel(abcInWindow.map((e) => e.behavior)),
    triggerLoops: metrics.triggerLoops.map(({ antecedent, behavior, count }) => ({
      antecedent,
      behavior,
      count,
    })),
    topContextTags: metrics.topContextTags,
    tabletEngagement: {
      communicationTaps: metrics.tabletEngagement.communicationTaps,
      promptCompletions: metrics.tabletEngagement.promptCompletions,
      regulationRequests: metrics.tabletEngagement.regulationRequests,
      avgCommunicationsPerDay: metrics.tabletEngagement.avgCommunicationsPerDay,
    },
    recoveryMinutesMedian: metrics.recoveryMinutesMedian,
    recoveryStats: metrics.recoveryStats
      ? {
          recoveryRate: metrics.recoveryStats.recoveryRate,
          medianRecoveryMs: metrics.recoveryStats.medianRecoveryMs,
          unrecoveredCount: metrics.recoveryStats.unrecoveredCount,
          recoveryConfidence: metrics.recoveryStats.recoveryConfidence,
          recoveryConfidenceRuleId: metrics.recoveryStats.recoveryConfidenceRuleId,
          recoveryConfidenceRationale: metrics.recoveryStats.recoveryConfidenceRationale,
        }
      : null,
    detectedPatterns: shouldAbstain ? [] : result.insights,
    insights: shouldAbstain ? [] : insights,
    inferences: shouldAbstain ? [] : result.inferences,
    skippedEvents: result.skippedEvents,
    warnings: result.meta.warnings,
    measurementQuality,
  });
}
