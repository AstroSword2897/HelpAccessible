import type { BehaviorEvent, TabletEvent } from "../schema";
import { mergeAnalyticsConfig, recoveryConfidenceMultiplier, type AnalyticsConfig } from "./analytics/config";
import { resolveConflictingPatterns } from "./conflicts";
import { displayLabel, normalizeLabel, normalizeTag, toMs } from "./normalize";
import { deriveRecoveryConfidence, RECOVERY_ABSTAIN_RULE_IDS } from "./recoveryConfidence";
import { behaviorEventInScope } from "./severityScope";
import {
  type DetectedPattern,
  type BehaviorPatternSeverity,
  detectedPatternSchema,
  LEGACY_INSIGHT_CATEGORY_BY_PATTERN,
  PATTERN_TAXONOMY_META,
  antecedentBehaviorSummary,
  talkAfterHardMomentsSummary,
} from "./patternTaxonomy";
import {
  computeWindowBounds,
  inHalfOpenInterval,
  MS_DAY,
  partitionEventsByWindow,
  type SkippedEvent,
} from "./windowing";
import { countAbcSeverityInWindow, type AbcSeverityCounts } from "./engine/severityCounts";

export type RecoveryStats = {
  recoveryRate: number;
  medianRecoveryMs: number | null;
  unrecoveredCount: number;
  recoveryConfidence: "low" | "medium" | "high" | null;
  recoveryConfidenceRuleId: string | null;
  recoveryConfidenceRationale: string | null;
  totalHighEvents: number;
  matchedCount: number;
};

export type TriggerLoop = {
  antecedent: string;
  behavior: string;
  count: number;
  highCount: number;
  antecedentNorm: string;
  /** TRIG-1: set when the entries were grouped by this situation tag rather than by their wording. */
  situationTag?: SituationTag;
};

/**
 * TRIG-1 (owner, 2026-12-25): tags that name what happened just before. An entry carrying one is grouped by it, so a
 * repeated trigger is found however it was worded; the first in this order wins. Setting tags (noise, sensory, ...)
 * are not here: they keep the context-tag route.
 */
export const SITUATION_TAGS = ["transition", "demand", "denied"] as const;
export type SituationTag = (typeof SITUATION_TAGS)[number];

function situationTagOf(event: BehaviorEvent): SituationTag | undefined {
  const tags = new Set((event.contextTags ?? []).map(normalizeTag));
  return SITUATION_TAGS.find((tag) => tags.has(tag));
}

export type PatternDetectionMetrics = {
  windowDays: number;
  triggerLoops: TriggerLoop[];
  recentHigh: number;
  priorHigh: number;
  recentTotal: number;
  priorTotal: number;
  recentHighRate: number | null;
  priorHighRate: number | null;
  topContextTags: Array<{ tag: string; count: number; highSeverityCount: number }>;
  recoveryStats: RecoveryStats | null;
  /** @deprecated use recoveryStats.medianRecoveryMs */
  recoveryMinutesMedian: number | null;
  tabletEngagement: {
    communicationTaps: number;
    promptCompletions: number;
    promptStarts: number;
    regulationRequests: number;
    avgCommunicationsPerDay: number | null;
  };
  recentAvgCommunicationsPerDay: number | null;
  priorAvgCommunicationsPerDay: number | null;
  recentAbcEventCount: number;
  priorAbcEventCount: number;
  abcEventCount: number;
  nearMissCommunicationTaps: number;
  skippedEvents: SkippedEvent[];
  severityCounts: AbcSeverityCounts;
  tabletEventCountInWindow: number;
  skippedEventCount: number;
};

/**
 * Log-scaled confidence: reaches ~0.85 at referenceScale events above threshold.
 * referenceScale default 20 reflects typical 4-week ABC volume in home programs.
 */
export function confidenceFromCount(
  count: number,
  threshold: number,
  referenceScale: number,
  cap = 1,
): number {
  if (count < threshold) return 0;
  const excess = count / threshold;
  const logFactor = Math.log2(excess + 1) / Math.log2(referenceScale + 1);
  return Math.min(cap, 0.5 + 0.5 * logFactor);
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

/**
 * Recovery assumes the next communication tap within maxRecoveryWindowMs may indicate
 * return to communication — not proof of functional recovery or causation.
 */
export function computeRecoveryStats(
  abcEvents: BehaviorEvent[],
  tabletEvents: TabletEvent[],
  config: AnalyticsConfig,
  engagementContext: {
    communicationTapsInWindow: number;
    nearMissCommunicationTaps: number;
    windowDays: number;
  },
): RecoveryStats | null {
  const intensityEpisodes = abcEvents
    .filter((e) => behaviorEventInScope(e, { kind: "intensity_episode" }))
    .map((e) => ({ ms: toMs(e.occurredAt) }))
    .filter((e): e is { ms: number } => e.ms != null)
    .sort((a, b) => a.ms - b.ms);

  if (intensityEpisodes.length === 0) return null;

  const commTaps = tabletEvents
    .filter((e) => e.eventType === "communication_tap")
    .map((e) => toMs(e.occurredAt))
    .filter((ms): ms is number => ms != null)
    .sort((a, b) => a - b);

  const consumedTapIndices = new Set<number>();
  const matchedGapsMs: number[] = [];
  let matchedCount = 0;

  // Greedy one-to-one matcher: each intensity episode consumes the earliest eligible
  // communication tap within maxRecoveryWindowMs. Later taps cannot match an earlier episode.
  // This avoids double-counting one tap as recovery for multiple episodes but may leave a
  // closer later tap unused if an earlier episode already claimed the nearest tap.
  for (const { ms: abcMs } of intensityEpisodes) {
    let bestIdx = -1;
    let bestGap = Infinity;
    for (let i = 0; i < commTaps.length; i += 1) {
      if (consumedTapIndices.has(i)) continue;
      const tapMs = commTaps[i];
      if (tapMs <= abcMs) continue;
      const gap = tapMs - abcMs;
      if (gap > config.maxRecoveryWindowMs) break;
      if (gap < bestGap) {
        bestGap = gap;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      consumedTapIndices.add(bestIdx);
      matchedGapsMs.push(bestGap);
      matchedCount += 1;
    }
  }

  const totalHighEvents = intensityEpisodes.length;
  const unrecoveredCount = totalHighEvents - matchedCount;
  const recoveryRate = totalHighEvents > 0 ? matchedCount / totalHighEvents : 0;
  const medianRecoveryMs = median(matchedGapsMs);

  const derived = deriveRecoveryConfidence({
    totalIntensityEpisodes: totalHighEvents,
    matchedCount,
    unrecoveredCount,
    medianRecoveryMs,
    communicationTapsInWindow: engagementContext.communicationTapsInWindow,
    nearMissCommunicationTaps: engagementContext.nearMissCommunicationTaps,
    windowDays: engagementContext.windowDays,
    config,
  });

  return {
    recoveryRate,
    medianRecoveryMs,
    unrecoveredCount,
    recoveryConfidence: derived.confidence,
    recoveryConfidenceRuleId: derived.ruleId,
    recoveryConfidenceRationale: derived.rationale,
    totalHighEvents,
    matchedCount,
  };
}

function buildTriggerLoops(
  events: BehaviorEvent[],
  config: AnalyticsConfig,
): TriggerLoop[] {
  const map = new Map<
    string,
    TriggerLoop & { key: string; latestMs: number }
  >();
  for (const event of events) {
    if (!behaviorEventInScope(event, { kind: "correlation", config })) continue;
    const antNorm = normalizeLabel(event.antecedent);
    const behNorm = normalizeLabel(event.behavior);
    if (!antNorm || !behNorm) continue;
    const situationTag = situationTagOf(event);
    const key = situationTag ? `tag:${situationTag}` : `${antNorm}::${behNorm}`;
    const isHighIntensity = behaviorEventInScope(event, { kind: "high_severity_only" });
    const ms = toMs(event.occurredAt) ?? Number.NEGATIVE_INFINITY;
    const example = { antecedent: displayLabel(event.antecedent), behavior: displayLabel(event.behavior), antecedentNorm: antNorm };
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      if (isHighIntensity) existing.highCount += 1;
      // TRIG-1: a tag group's wording differs per entry, so its example is the most recent entry.
      if (situationTag && ms > existing.latestMs) Object.assign(existing, example, { latestMs: ms });
    } else {
      map.set(key, {
        ...example,
        count: 1,
        highCount: isHighIntensity ? 1 : 0,
        ...(situationTag ? { situationTag } : {}),
        key,
        latestMs: ms,
      });
    }
  }
  return Array.from(map.values())
    .filter((row) => row.count >= 2)
    // M10: ties broken on the normalised key, so the order (and instanceKey, trace order, the gate's sign-off key)
    // never follows the order events were loaded in.
    .sort((a, b) => b.count - a.count || compareKeys(a.key, b.key))
    .slice(0, 5)
    .map(({ antecedent, behavior, count, highCount, antecedentNorm, situationTag }) => ({
      antecedent,
      behavior,
      count,
      highCount,
      antecedentNorm,
      ...(situationTag ? { situationTag } : {}),
    }));
}

/** Locale-independent code-unit order, so the tie-break is the same on every server. */
function compareKeys(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function buildContextTags(
  events: BehaviorEvent[],
): Array<{ tag: string; count: number; highSeverityCount: number }> {
  const map = new Map<string, { tag: string; count: number; highSeverityCount: number }>();
  for (const event of events) {
    for (const rawTag of event.contextTags ?? []) {
      const tag = normalizeTag(rawTag);
      if (!tag) continue;
      const existing = map.get(tag);
      if (existing) {
        existing.count += 1;
        if (behaviorEventInScope(event, { kind: "intensity_episode" })) {
          existing.highSeverityCount += 1;
        }
      } else {
        map.set(tag, {
          tag,
          count: 1,
          highSeverityCount: behaviorEventInScope(event, { kind: "intensity_episode" }) ? 1 : 0,
        });
      }
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.highSeverityCount - a.highSeverityCount || b.count - a.count)
    .slice(0, 6);
}

function countAbcInHalfOpen(
  events: BehaviorEvent[],
  startMs: number,
  endMs: number,
): {
  total: number;
  high: number;
} {
  let total = 0;
  let high = 0;
  for (const e of events) {
    const ms = toMs(e.occurredAt);
    if (ms == null || !inHalfOpenInterval(ms, startMs, endMs)) continue;
    total += 1;
    if (behaviorEventInScope(e, { kind: "high_severity_only" })) high += 1;
  }
  return { total, high };
}

function avgCommunicationsPerDay(
  tabletInWindow: TabletEvent[],
  recentStartMs: number,
  nowMs: number,
  config: AnalyticsConfig,
): number | null {
  const commEvents = tabletInWindow.filter((e) => {
    const ms = toMs(e.occurredAt);
    return ms != null && e.eventType === "communication_tap" && inHalfOpenInterval(ms, recentStartMs, nowMs);
  });
  if (commEvents.length === 0) return null;

  const firstMs = commEvents.reduce((min, e) => {
    const ms = toMs(e.occurredAt)!;
    return ms < min ? ms : min;
  }, nowMs);

  const spanDays = Math.max(1, (nowMs - firstMs) / MS_DAY);
  const denominator = Math.min(config.avgCommDenominatorCapDays, spanDays);
  return commEvents.length / denominator;
}

export function computePatternMetrics(input: {
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
  windowDays: number;
  now?: Date;
  config?: Partial<AnalyticsConfig>;
}): PatternDetectionMetrics {
  const config = mergeAnalyticsConfig({ windowDays: input.windowDays, ...input.config });
  const now = input.now ?? new Date();
  const { windowStartMs, nowMs, recentStartMs, priorStartMs } = computeWindowBounds(config.windowDays, now);

  const abcPartition = partitionEventsByWindow(input.behaviorEvents, windowStartMs, nowMs, "abc");
  const tabletPartition = partitionEventsByWindow(input.tabletEvents, windowStartMs, nowMs, "tablet");
  const abcInWindow = abcPartition.inWindow;
  const tabletInWindow = tabletPartition.inWindow;
  const skippedEvents = [...abcPartition.skipped, ...tabletPartition.skipped];

  // Trend buckets span 2×windowDays: prior [priorStartMs, recentStartMs), recent [recentStartMs, nowMs).
  const abcForTrend = input.behaviorEvents.filter((e) => {
    const ms = toMs(e.occurredAt);
    return ms != null && ms >= priorStartMs && ms <= nowMs;
  });
  const tabletForTrend = input.tabletEvents.filter((e) => {
    const ms = toMs(e.occurredAt);
    return ms != null && ms >= priorStartMs && ms <= nowMs;
  });

  const recentAbc = countAbcInHalfOpen(abcForTrend, recentStartMs, nowMs);
  const priorAbc = countAbcInHalfOpen(abcForTrend, priorStartMs, recentStartMs);

  const recentHighRate =
    recentAbc.total > 0 ? recentAbc.high / recentAbc.total : null;
  const priorHighRate = priorAbc.total > 0 ? priorAbc.high / priorAbc.total : null;

  const recentAvgCommunicationsPerDay = avgCommunicationsPerDay(tabletForTrend, recentStartMs, nowMs, config);
  const priorAvgCommunicationsPerDay = avgCommunicationsPerDay(tabletForTrend, priorStartMs, recentStartMs, config);

  const nearMissStart = nowMs - config.windowDays * config.engagementGapNearMissLookbackMultiplier * MS_DAY;
  const nearMissCommunicationTaps = input.tabletEvents.filter((e) => {
    const ms = toMs(e.occurredAt);
    return (
      ms != null &&
      e.eventType === "communication_tap" &&
      ms >= nearMissStart &&
      ms < windowStartMs
    );
  }).length;

  const communicationTapsInWindow = tabletInWindow.filter((e) => e.eventType === "communication_tap").length;

  const recoveryStats = computeRecoveryStats(abcInWindow, tabletInWindow, config, {
    communicationTapsInWindow,
    nearMissCommunicationTaps,
    windowDays: config.windowDays,
  });

  const severityCounts = countAbcSeverityInWindow(abcInWindow);
  const tabletEventCountInWindow = tabletInWindow.length;
  const skippedEventCount = skippedEvents.length;

  return {
    windowDays: config.windowDays,
    triggerLoops: buildTriggerLoops(abcInWindow, config),
    recentHigh: recentAbc.high,
    priorHigh: priorAbc.high,
    recentTotal: recentAbc.total,
    priorTotal: priorAbc.total,
    recentHighRate,
    priorHighRate,
    topContextTags: buildContextTags(abcInWindow),
    recoveryStats,
    recoveryMinutesMedian:
      recoveryStats?.medianRecoveryMs != null
        ? Math.round(recoveryStats.medianRecoveryMs / (60 * 1000))
        : null,
    tabletEngagement: {
      communicationTaps: tabletInWindow.filter((e) => e.eventType === "communication_tap").length,
      promptCompletions: tabletInWindow.filter((e) => e.eventType === "prompt_completed").length,
      promptStarts: tabletInWindow.filter((e) => e.eventType === "prompt_started").length,
      // M6: one per calm-break opening; "Ready for more" (exit) closes the same episode and is not counted again.
      regulationRequests: tabletInWindow.filter((e) => e.eventType === "regulation_enter_requested").length,
      avgCommunicationsPerDay: recentAvgCommunicationsPerDay,
    },
    recentAvgCommunicationsPerDay,
    priorAvgCommunicationsPerDay,
    recentAbcEventCount: recentAbc.total,
    priorAbcEventCount: priorAbc.total,
    abcEventCount: abcInWindow.length,
    nearMissCommunicationTaps,
    skippedEvents,
    severityCounts,
    tabletEventCountInWindow,
    skippedEventCount,
  };
}

/**
 * True escape-loop detection would require consequence classification, negative reinforcement
 * evidence, temporal chains, and a confirmed function hypothesis from formal FBA.
 * Current detection is A→B co-occurrence only (renamed A_B_HIGH_CORRELATION): repeated
 * antecedent+behavior labels in-window, not temporal ordering, function, or reinforcement.
 */
/**
 * M2 (docs/behavior/BLM_MEASUREMENT_FIXES.md): a pattern whose count-based confidence is 0 had fewer observations than
 * its own threshold (confidenceFromCount). It is held back, never emitted: it must not drive a suggestion, an "action"
 * severity or clinician review. Patterns with a fixed confidence are never held back by this rule.
 */
export function isSampleSufficient(pattern: Pick<DetectedPattern, "confidence">): boolean {
  return pattern.confidence > 0;
}

export type PatternDetectionResult = {
  patterns: DetectedPattern[];
  /** Pattern ids that met their condition on fewer observations than their threshold, so were not emitted. */
  heldBack: DetectedPattern["patternId"][];
};

/** Splits on sample sufficiency, then resolves conflicts among the sufficient ones (a held-back pattern suppresses nothing). */
export function finalizePatterns(candidates: DetectedPattern[]): PatternDetectionResult {
  return {
    patterns: resolveConflictingPatterns(candidates.filter(isSampleSufficient)).slice(0, 10),
    heldBack: candidates.filter((p) => !isSampleSufficient(p)).map((p) => p.patternId),
  };
}

export function detectBehaviorPatterns(
  metrics: PatternDetectionMetrics,
  configInput?: Partial<AnalyticsConfig>,
): DetectedPattern[] {
  return detectBehaviorPatternsDetailed(metrics, configInput).patterns;
}

export function detectBehaviorPatternsDetailed(
  metrics: PatternDetectionMetrics,
  configInput?: Partial<AnalyticsConfig>,
): PatternDetectionResult {
  const config = mergeAnalyticsConfig({
    windowDays: metrics.windowDays,
    ...configInput,
  });
  const patterns: DetectedPattern[] = [];
  const { windowDays } = metrics;
  const refScale = config.confidenceReferenceScale;

  const topLoops = metrics.triggerLoops.slice(0, 2);
  for (let index = 0; index < topLoops.length; index += 1) {
    const loop = topLoops[index];
    const highFraction = loop.count > 0 ? loop.highCount / loop.count : 0;
    const isEscalating =
      loop.count >= config.correlationEscalatingMinCount &&
      highFraction >= config.escalatingHighSeverityFraction;

    if (isEscalating) {
      patterns.push(
        detectedPatternSchema.parse({
          patternId: "A_B_HIGH_CORRELATION_ESCALATING",
          severity: "action",
          confidence: confidenceFromCount(loop.count, config.correlationEscalatingMinCount, refScale),
          title: PATTERN_TAXONOMY_META.A_B_HIGH_CORRELATION_ESCALATING.label,
          summary: antecedentBehaviorSummary({ antecedent: loop.antecedent, behavior: loop.behavior, count: loop.count, windowDays, highPercent: Math.round(highFraction * 100), situationTag: loop.situationTag }),
          evidence: {
            count: loop.count,
            threshold: config.correlationEscalatingMinCount,
            windowDays,
            sampleLabels: [loop.antecedent, loop.behavior],
            antecedents: [loop.antecedentNorm],
            ...(loop.situationTag ? { situationTag: loop.situationTag } : {}),
            instanceKey: `loop-${index}`,
          },
        }),
      );
    } else {
      patterns.push(
        detectedPatternSchema.parse({
          patternId: "A_B_HIGH_CORRELATION",
          severity: "watch",
          confidence: confidenceFromCount(loop.count, config.correlationLoopMinCount, refScale),
          title: PATTERN_TAXONOMY_META.A_B_HIGH_CORRELATION.label,
          summary: antecedentBehaviorSummary({ antecedent: loop.antecedent, behavior: loop.behavior, count: loop.count, windowDays, situationTag: loop.situationTag }),
          evidence: {
            count: loop.count,
            threshold: config.correlationLoopMinCount,
            windowDays,
            sampleLabels: [loop.antecedent, loop.behavior],
            antecedents: [loop.antecedentNorm],
            ...(loop.situationTag ? { situationTag: loop.situationTag } : {}),
            instanceKey: `loop-${index}`,
          },
        }),
      );
    }
  }

  if (
    metrics.priorHighRate != null &&
    metrics.recentHighRate != null &&
    metrics.priorTotal > 0 &&
    metrics.recentHighRate > metrics.priorHighRate + config.severityRateDelta
  ) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "SEVERITY_RISING",
        severity:
          metrics.recentHighRate >= (metrics.priorHighRate ?? 0) + config.severityRateDelta * 2
            ? "action"
            : "watch",
        confidence: confidenceFromCount(metrics.recentHigh, 2, refScale),
        title: "Rising high-severity rate",
        summary: `High-severity rate ${(metrics.recentHighRate * 100).toFixed(0)}% (${metrics.recentHigh}/${metrics.recentTotal}) vs prior ${(metrics.priorHighRate * 100).toFixed(0)}% (${metrics.priorHigh}/${metrics.priorTotal}).`,
        evidence: {
          count: metrics.recentHigh,
          threshold: config.severityRateDelta,
          windowDays,
          highRate: metrics.recentHighRate,
          priorHighRate: metrics.priorHighRate,
          rawHighCount: metrics.recentHigh,
          priorRawHighCount: metrics.priorHigh,
          totalCount: metrics.recentTotal,
          priorTotalCount: metrics.priorTotal,
        },
      }),
    );
  } else if (
    metrics.priorHighRate != null &&
    metrics.priorHighRate > 0 &&
    // M3: a drop needs at least this many prior highs to describe, mirroring SEVERITY_RISING's 2 recent highs.
    metrics.priorHigh >= config.severityEasingMinPriorHighCount &&
    metrics.recentHighRate != null &&
    metrics.recentHighRate < metrics.priorHighRate
  ) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "SEVERITY_EASING",
        severity: "info",
        confidence: config.severityEasingConfidence,
        title: PATTERN_TAXONOMY_META.SEVERITY_EASING.label,
        summary: `High-severity rate eased from ${(metrics.priorHighRate * 100).toFixed(0)}% to ${(metrics.recentHighRate * 100).toFixed(0)}%.`,
        evidence: {
          count: metrics.recentHigh,
          windowDays,
          highRate: metrics.recentHighRate,
          priorHighRate: metrics.priorHighRate,
          rawHighCount: metrics.recentHigh,
          priorRawHighCount: metrics.priorHigh,
          totalCount: metrics.recentTotal,
          priorTotalCount: metrics.priorTotal,
        },
      }),
    );
  }

  const qualifyingTags = metrics.topContextTags.filter(
    (t) => t.highSeverityCount >= config.contextTagIntensityMinCount,
  );
  for (const tagRow of qualifyingTags) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "HIGH_CONTEXT_TAG_LOAD",
        severity:
          tagRow.highSeverityCount >= config.contextTagWatchIntensityMinCount ? "watch" : "info",
        confidence: confidenceFromCount(tagRow.highSeverityCount, config.contextTagIntensityMinCount, refScale),
        title: `Context signal: ${tagRow.tag}`,
        summary: `The "${tagRow.tag}" tag appears on ${tagRow.highSeverityCount} high-intensity entries (rated high or tagged as intense).`,
        evidence: {
          count: tagRow.highSeverityCount,
          threshold: config.contextTagIntensityMinCount,
          windowDays,
          sampleLabels: [tagRow.tag],
          instanceKey: `tag-${tagRow.tag}`,
        },
      }),
    );
  }

  const rs = metrics.recoveryStats;
  // M4: abstain without a Talk channel in the window (same rule as the registry matcher).
  if (rs && rs.totalHighEvents >= 1 && !(rs.recoveryConfidenceRuleId && RECOVERY_ABSTAIN_RULE_IDS.has(rs.recoveryConfidenceRuleId))) {
    const medianMin =
      rs.medianRecoveryMs != null ? Math.round(rs.medianRecoveryMs / (60 * 1000)) : null;
    const shouldFire =
      rs.recoveryRate < config.recoveryRateThreshold ||
      (medianMin != null && medianMin >= config.recoveryMedianMinutesThreshold);

    if (shouldFire) {
      const confidenceScale = recoveryConfidenceMultiplier(rs.recoveryConfidence, config);
      patterns.push(
        detectedPatternSchema.parse({
          patternId: "LOW_RECOVERY_RATE",
          severity: "watch",
          confidence: confidenceFromCount(rs.totalHighEvents, 2, refScale) * confidenceScale,
          title: PATTERN_TAXONOMY_META.LOW_RECOVERY_RATE.label,
          summary: talkAfterHardMomentsSummary({
            matchedCount: rs.matchedCount,
            totalHighEvents: rs.totalHighEvents,
            unmatchedCount: rs.unrecoveredCount,
            medianGapMinutes: medianMin,
            windowHours: Math.round(config.maxRecoveryWindowMs / (60 * 60 * 1000)),
            note: rs.recoveryConfidenceRationale,
          }),
          evidence: {
            count: rs.matchedCount,
            threshold: rs.totalHighEvents,
            windowDays,
            recoveryRate: rs.recoveryRate,
            medianRecoveryMs: rs.medianRecoveryMs ?? undefined,
            unrecoveredCount: rs.unrecoveredCount,
            recoveryConfidence: rs.recoveryConfidence ?? undefined,
            recoveryConfidenceRuleId: rs.recoveryConfidenceRuleId ?? undefined,
            recoveryConfidenceRationale: rs.recoveryConfidenceRationale ?? undefined,
          },
        }),
      );
    }
  }

  const { promptStarts, promptCompletions } = metrics.tabletEngagement;
  if (
    promptStarts >= config.promptStartsMinCount &&
    promptCompletions / Math.max(promptStarts, 1) < config.promptCompletionRatioMax
  ) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "HIGH_PROMPT_DEPENDENCY",
        severity: "watch",
        confidence: confidenceFromCount(promptStarts, config.promptStartsMinCount, refScale),
        title: PATTERN_TAXONOMY_META.HIGH_PROMPT_DEPENDENCY.label,
        summary: `${promptStarts} lesson starts vs ${promptCompletions} completions in ${windowDays} days.`,
        evidence: { count: promptStarts, threshold: config.promptStartsMinCount, windowDays },
      }),
    );
  }

  if (
    metrics.abcEventCount >= config.interactionGapMinAbcCount &&
    metrics.tabletEngagement.communicationTaps === 0
  ) {
    const nearMiss = metrics.nearMissCommunicationTaps > 0;
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "INTERACTION_DATA_GAP",
        severity: "info",
        confidence: nearMiss
          ? config.interactionGapNearMissConfidence
          : config.interactionGapFullConfidence,
        title: PATTERN_TAXONOMY_META.INTERACTION_DATA_GAP.label,
        summary: nearMiss
          ? "Behavior logs and tablet taps do not overlap in this window. Older taps exist outside the window. Check whether the learner used speech, paper, or another device."
          : "Behavior logs and tablet taps do not overlap in this window. Check whether the learner used speech, paper, or another device.",
        evidence: {
          count: metrics.abcEventCount,
          threshold: config.interactionGapMinAbcCount,
          windowDays,
          nearMissLookback: nearMiss,
        },
      }),
    );
  } else if (
    metrics.tabletEngagement.avgCommunicationsPerDay != null &&
    metrics.tabletEngagement.avgCommunicationsPerDay >= config.steadyCommunicationPerDayMin
  ) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "ENGAGEMENT_STEADY",
        severity: "info",
        confidence: config.engagementSteadyConfidence,
        title: PATTERN_TAXONOMY_META.ENGAGEMENT_STEADY.label,
        summary: `Averaging ${metrics.tabletEngagement.avgCommunicationsPerDay.toFixed(1)} Talk taps per day.`,
        evidence: {
          count: Math.round(metrics.tabletEngagement.avgCommunicationsPerDay),
          threshold: config.steadyCommunicationPerDayMin,
          windowDays,
        },
      }),
    );
  }

  if (metrics.tabletEngagement.regulationRequests >= config.regulationRequestsMinCount) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "REGULATION_REQUESTS_FREQUENT",
        severity: "info",
        confidence: confidenceFromCount(
          metrics.tabletEngagement.regulationRequests,
          config.regulationRequestsMinCount,
          refScale,
        ),
        title: PATTERN_TAXONOMY_META.REGULATION_REQUESTS_FREQUENT.label,
        summary: `Calm break opened ${metrics.tabletEngagement.regulationRequests} times on the tablet.`,
        evidence: {
          count: metrics.tabletEngagement.regulationRequests,
          threshold: config.regulationRequestsMinCount,
          windowDays,
        },
      }),
    );
  }

  return finalizePatterns(patterns);
}

/** Backward-compatible insight shape keyed by stable pattern IDs. */
export function patternsToLegacyInsights(patterns: DetectedPattern[]): Array<{
  id: DetectedPattern["patternId"];
  category: "trigger_loop" | "severity_trend" | "regulation" | "engagement" | "context" | "data_quality";
  title: string;
  summary: string;
  severity: BehaviorPatternSeverity;
  evidence: DetectedPattern["evidence"];
  patternId: DetectedPattern["patternId"];
}> {
  return patterns.map((p) => ({
    id: p.patternId,
    patternId: p.patternId,
    category: LEGACY_INSIGHT_CATEGORY_BY_PATTERN[p.patternId],
    title: p.title,
    summary: p.summary,
    severity: p.severity,
    evidence: p.evidence,
  }));
}

export type { SkippedEvent };
