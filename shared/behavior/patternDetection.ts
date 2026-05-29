import type { BehaviorEvent, TabletEvent } from "../schema";
import {
  type DetectedPattern,
  type BehaviorPatternSeverity,
  detectedPatternSchema,
} from "./patternTaxonomy";

const MS_DAY = 24 * 60 * 60 * 1000;

function toMs(value: unknown): number {
  const ms = new Date(String(value ?? "")).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function normalizeLabel(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80);
}

function displayLabel(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > 80 ? `${trimmed.slice(0, 77)}…` : trimmed;
}

export type PatternDetectionMetrics = {
  windowDays: number;
  triggerLoops: Array<{ antecedent: string; behavior: string; count: number }>;
  recentHigh: number;
  priorHigh: number;
  topContextTags: Array<{ tag: string; count: number; highSeverityCount: number }>;
  recoveryMinutesMedian: number | null;
  tabletEngagement: {
    communicationTaps: number;
    promptCompletions: number;
    promptStarts: number;
    regulationRequests: number;
    avgCommunicationsPerDay: number | null;
  };
  abcEventCount: number;
};

export function computePatternMetrics(input: {
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
  windowDays: number;
  now?: Date;
}): PatternDetectionMetrics {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const windowStartMs = nowMs - input.windowDays * MS_DAY;

  const abcInWindow = input.behaviorEvents.filter((e) => {
    const ms = toMs(e.occurredAt);
    return ms >= windowStartMs && ms <= nowMs;
  });

  const tabletInWindow = input.tabletEvents.filter((e) => {
    const ms = toMs(e.occurredAt);
    return ms >= windowStartMs && ms <= nowMs;
  });

  const recentStart = nowMs - 7 * MS_DAY;
  const priorStart = nowMs - 14 * MS_DAY;
  const recentHigh = abcInWindow.filter(
    (e) => e.severity === "high" && toMs(e.occurredAt) >= recentStart,
  ).length;
  const priorHigh = abcInWindow.filter(
    (e) => e.severity === "high" && toMs(e.occurredAt) >= priorStart && toMs(e.occurredAt) < recentStart,
  ).length;

  const commLast7 = tabletInWindow.filter(
    (e) => e.eventType === "communication_tap" && toMs(e.occurredAt) >= recentStart,
  ).length;

  return {
    windowDays: input.windowDays,
    triggerLoops: buildTriggerLoops(abcInWindow),
    recentHigh,
    priorHigh,
    topContextTags: buildContextTags(abcInWindow),
    recoveryMinutesMedian: computeRecoveryMinutes(abcInWindow, tabletInWindow),
    tabletEngagement: {
      communicationTaps: tabletInWindow.filter((e) => e.eventType === "communication_tap").length,
      promptCompletions: tabletInWindow.filter((e) => e.eventType === "prompt_completed").length,
      promptStarts: tabletInWindow.filter((e) => e.eventType === "prompt_started").length,
      regulationRequests: tabletInWindow.filter(
        (e) => e.eventType === "regulation_enter_requested" || e.eventType === "regulation_exit_requested",
      ).length,
      avgCommunicationsPerDay: commLast7 > 0 ? commLast7 / 7 : null,
    },
    abcEventCount: abcInWindow.length,
  };
}

function buildTriggerLoops(events: BehaviorEvent[]): Array<{ antecedent: string; behavior: string; count: number }> {
  const map = new Map<string, { antecedent: string; behavior: string; count: number }>();
  for (const event of events) {
    const antNorm = normalizeLabel(event.antecedent);
    const behNorm = normalizeLabel(event.behavior);
    if (!antNorm || !behNorm) continue;
    const key = `${antNorm}::${behNorm}`;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(key, {
        antecedent: displayLabel(event.antecedent),
        behavior: displayLabel(event.behavior),
        count: 1,
      });
    }
  }
  return Array.from(map.values()).filter((row) => row.count >= 2).sort((a, b) => b.count - a.count).slice(0, 5);
}

function buildContextTags(events: BehaviorEvent[]): Array<{ tag: string; count: number; highSeverityCount: number }> {
  const map = new Map<string, { tag: string; count: number; highSeverityCount: number }>();
  for (const event of events) {
    for (const rawTag of event.contextTags ?? []) {
      const tag = normalizeLabel(rawTag);
      if (!tag) continue;
      const existing = map.get(tag);
      if (existing) {
        existing.count += 1;
        if (event.severity === "high") existing.highSeverityCount += 1;
      } else {
        map.set(tag, {
          tag: rawTag.trim().toLowerCase(),
          count: 1,
          highSeverityCount: event.severity === "high" ? 1 : 0,
        });
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => b.highSeverityCount - a.highSeverityCount || b.count - a.count).slice(0, 6);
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

function computeRecoveryMinutes(abcEvents: BehaviorEvent[], tabletEvents: TabletEvent[]): number | null {
  const highAbc = abcEvents
    .filter((e) => e.severity === "high")
    .map((e) => toMs(e.occurredAt))
    .filter((ms) => ms > 0)
    .sort((a, b) => a - b);

  if (highAbc.length === 0) return null;

  const commTaps = tabletEvents
    .filter((e) => e.eventType === "communication_tap")
    .map((e) => toMs(e.occurredAt))
    .filter((ms) => ms > 0)
    .sort((a, b) => a - b);

  const recoveryMinutes: number[] = [];
  for (const abcMs of highAbc) {
    const nextTap = commTaps.find((tapMs) => tapMs > abcMs && tapMs - abcMs <= 24 * MS_DAY);
    if (nextTap != null) {
      recoveryMinutes.push((nextTap - abcMs) / (60 * 1000));
    }
  }

  return median(recoveryMinutes);
}

function confidenceFromCount(count: number, threshold: number, cap = 1): number {
  if (count < threshold) return 0;
  return Math.min(cap, 0.5 + (count - threshold) * 0.15);
}

export function detectBehaviorPatterns(metrics: PatternDetectionMetrics): DetectedPattern[] {
  const patterns: DetectedPattern[] = [];
  const { windowDays } = metrics;

  const topLoops = metrics.triggerLoops.slice(0, 2);
  for (let index = 0; index < topLoops.length; index += 1) {
    const loop = topLoops[index];
    if (loop.count >= 3) {
      patterns.push(
        detectedPatternSchema.parse({
          patternId: "A_B_ESCAPE_LOOP_ESCALATING",
          severity: "action",
          confidence: confidenceFromCount(loop.count, 3),
          title: "Escalating antecedent → behavior loop",
          summary: `"${loop.antecedent}" often precedes "${loop.behavior}" (${loop.count} times in ${windowDays} days).`,
          evidence: {
            count: loop.count,
            threshold: 3,
            windowDays,
            sampleLabels: [loop.antecedent, loop.behavior],
            instanceKey: `loop-${index}`,
          },
        }),
      );
    } else {
      patterns.push(
        detectedPatternSchema.parse({
          patternId: "A_B_ESCAPE_LOOP",
          severity: "watch",
          confidence: confidenceFromCount(loop.count, 2),
          title: "Recurring antecedent → behavior loop",
          summary: `"${loop.antecedent}" often precedes "${loop.behavior}" (${loop.count} times in ${windowDays} days).`,
          evidence: {
            count: loop.count,
            threshold: 2,
            windowDays,
            sampleLabels: [loop.antecedent, loop.behavior],
            instanceKey: `loop-${index}`,
          },
        }),
      );
    }
  }

  if (metrics.recentHigh > metrics.priorHigh + 1) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "SEVERITY_RISING",
        severity: metrics.recentHigh >= metrics.priorHigh + 3 ? "action" : "watch",
        confidence: confidenceFromCount(metrics.recentHigh, 2),
        title: "Rising high-severity frequency",
        summary: `${metrics.recentHigh} high-severity ABC entries in the last 7 days vs ${metrics.priorHigh} in the prior week.`,
        evidence: { count: metrics.recentHigh, threshold: metrics.priorHigh + 1, windowDays: 7 },
      }),
    );
  } else if (metrics.priorHigh > 0 && metrics.recentHigh < metrics.priorHigh) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "SEVERITY_EASING",
        severity: "info",
        confidence: 0.7,
        title: "Easing high-severity frequency",
        summary: `High-severity entries dropped from ${metrics.priorHigh} to ${metrics.recentHigh} week over week.`,
        evidence: { count: metrics.recentHigh, windowDays: 7 },
      }),
    );
  }

  const topTag = metrics.topContextTags.find((t) => t.highSeverityCount >= 2);
  if (topTag) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "HIGH_CONTEXT_TAG_LOAD",
        severity: topTag.highSeverityCount >= 3 ? "watch" : "info",
        confidence: confidenceFromCount(topTag.highSeverityCount, 2),
        title: `Context signal: ${topTag.tag}`,
        summary: `The "${topTag.tag}" tag appears in ${topTag.highSeverityCount} high-severity entries.`,
        evidence: {
          count: topTag.highSeverityCount,
          threshold: 2,
          windowDays,
          sampleLabels: [topTag.tag],
        },
      }),
    );
  }

  if (metrics.recoveryMinutesMedian != null && metrics.recoveryMinutesMedian >= 60) {
    const rounded = Math.round(metrics.recoveryMinutesMedian);
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "LOW_RECOVERY_RATE",
        severity: "watch",
        confidence: confidenceFromCount(rounded, 60),
        title: "Slow return to communication after intensity",
        summary: `Median return to tablet communication after high-severity ABC is ~${rounded} minutes.`,
        evidence: { count: rounded, threshold: 60, windowDays },
      }),
    );
  }

  const { promptStarts, promptCompletions } = metrics.tabletEngagement;
  if (promptStarts >= 3 && promptCompletions / Math.max(promptStarts, 1) < 0.5) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "HIGH_PROMPT_DEPENDENCY",
        severity: "watch",
        confidence: confidenceFromCount(promptStarts, 3),
        title: "Lessons started more than completed",
        summary: `${promptStarts} lesson starts vs ${promptCompletions} completions in ${windowDays} days.`,
        evidence: { count: promptStarts, threshold: 3, windowDays },
      }),
    );
  }

  if (metrics.abcEventCount >= 3 && metrics.tabletEngagement.communicationTaps === 0) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "ENGAGEMENT_GAP",
        severity: "watch",
        confidence: 0.75,
        title: "ABC logged without tablet communication",
        summary: "Behavior entries were logged but no tablet communication taps were recorded in this window.",
        evidence: { count: metrics.abcEventCount, threshold: 3, windowDays },
      }),
    );
  } else if (
    metrics.tabletEngagement.avgCommunicationsPerDay != null &&
    metrics.tabletEngagement.avgCommunicationsPerDay >= 2
  ) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "ENGAGEMENT_STEADY",
        severity: "info",
        confidence: 0.8,
        title: "Steady tablet communication",
        summary: `Averaging ${metrics.tabletEngagement.avgCommunicationsPerDay.toFixed(1)} communication taps per day.`,
        evidence: {
          count: Math.round(metrics.tabletEngagement.avgCommunicationsPerDay),
          threshold: 2,
          windowDays: 7,
        },
      }),
    );
  }

  if (metrics.tabletEngagement.regulationRequests >= 2) {
    patterns.push(
      detectedPatternSchema.parse({
        patternId: "REGULATION_REQUESTS_FREQUENT",
        severity: "info",
        confidence: confidenceFromCount(metrics.tabletEngagement.regulationRequests, 2),
        title: "Frequent regulation mode use",
        summary: `${metrics.tabletEngagement.regulationRequests} regulation enter/exit requests on the tablet.`,
        evidence: {
          count: metrics.tabletEngagement.regulationRequests,
          threshold: 2,
          windowDays,
        },
      }),
    );
  }

  return patterns.slice(0, 10);
}

/** Backward-compatible insight shape keyed by stable pattern IDs. */
export function patternsToLegacyInsights(patterns: DetectedPattern[]): Array<{
  id: string;
  category: "trigger_loop" | "severity_trend" | "regulation" | "engagement" | "context";
  title: string;
  summary: string;
  severity: BehaviorPatternSeverity;
  evidence: DetectedPattern["evidence"];
  patternId: DetectedPattern["patternId"];
}> {
  const categoryByPattern: Record<
    DetectedPattern["patternId"],
    "trigger_loop" | "severity_trend" | "regulation" | "engagement" | "context"
  > = {
    A_B_ESCAPE_LOOP: "trigger_loop",
    A_B_ESCAPE_LOOP_ESCALATING: "trigger_loop",
    SEVERITY_RISING: "severity_trend",
    SEVERITY_EASING: "severity_trend",
    HIGH_CONTEXT_TAG_LOAD: "context",
    LOW_RECOVERY_RATE: "regulation",
    HIGH_PROMPT_DEPENDENCY: "engagement",
    ENGAGEMENT_GAP: "engagement",
    ENGAGEMENT_STEADY: "engagement",
    REGULATION_REQUESTS_FREQUENT: "regulation",
  };

  return patterns.map((p) => ({
    id: p.patternId,
    patternId: p.patternId,
    category: categoryByPattern[p.patternId],
    title: p.title,
    summary: p.summary,
    severity: p.severity,
    evidence: p.evidence,
  }));
}
