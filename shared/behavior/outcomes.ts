import type { RankedIntervention } from "./interventionRules";
import { INTERVENTION_CATALOG } from "./interventionCatalog";
import { addDays, toISODate } from "./primitives";

export interface CompletionRecord {
  interventionId: string;
  completedAt: Date;
}

export interface AdherenceResult {
  completedCount: number;
  recommendedCount: number;
  rate: number;
  byIntervention: Record<
    string,
    {
      interventionTitle: string;
      recommended: number;
      completed: number;
      rate: number;
      lastCompletedAt: Date | null;
    }
  >;
  dataQualityNote: string | null;
}

export function computeAdherence7d(
  completions: readonly CompletionRecord[],
  recommendations: readonly RankedIntervention[],
): AdherenceResult {
  const byId: Record<
    string,
    {
      interventionTitle: string;
      recommended: number;
      completed: number;
      lastCompletedAt: Date | null;
    }
  > = {};

  for (const rec of recommendations) {
    const id = rec.interventionId;
    const title = INTERVENTION_CATALOG[id as keyof typeof INTERVENTION_CATALOG]?.title ?? id;
    if (!byId[id]) {
      byId[id] = { interventionTitle: title, recommended: 1, completed: 0, lastCompletedAt: null };
    }
  }

  for (const c of completions) {
    const entry = byId[c.interventionId];
    if (!entry) continue;
    entry.completed += 1;
    if (!entry.lastCompletedAt || c.completedAt > entry.lastCompletedAt) {
      entry.lastCompletedAt = c.completedAt;
    }
  }

  const recommendedCount = Object.keys(byId).length;
  const completedCount = Object.values(byId).filter((e) => e.completed > 0).length;
  const rate = recommendedCount === 0 ? 0 : Math.min(1, completedCount / recommendedCount);

  const dataQualityNote =
    recommendedCount === 0
      ? "No recommendations were active this period; adherence cannot be computed."
      : completedCount === 0 && recommendedCount >= 3
        ? "No completions recorded. Log completions when caregivers finish recommended actions."
        : null;

  const byIntervention: AdherenceResult["byIntervention"] = {};
  for (const [id, e] of Object.entries(byId)) {
    byIntervention[id] = {
      interventionTitle: e.interventionTitle,
      recommended: e.recommended,
      completed: e.completed,
      rate: e.recommended === 0 ? 0 : Math.min(1, e.completed / e.recommended),
      lastCompletedAt: e.lastCompletedAt,
    };
  }

  return { completedCount, recommendedCount, rate, byIntervention, dataQualityNote };
}

export interface BehaviorEventSlice {
  occurredAt: Date;
  severity: "low" | "medium" | "high";
}

export interface WeekBucket {
  weekStart: string;
  weekEnd: string;
  abcCount: number;
  highCount: number;
}

export interface FrequencyTrendResult {
  weeks: WeekBucket[];
  direction: "rising" | "falling" | "stable" | "insufficient_data";
  slopeEventsPerWeek: number;
  sufficientData: boolean;
}

export function computeFrequencyTrend(
  events: readonly BehaviorEventSlice[],
  now: Date,
  buckets: 2 | 3 | 4 = 4,
): FrequencyTrendResult {
  const weeks: WeekBucket[] = [];

  for (let i = 0; i < buckets; i++) {
    const weekEnd = addDays(now, -(buckets - i - 1) * 7);
    const weekStart = addDays(now, -(buckets - i) * 7);
    const inWindow = events.filter((e) => e.occurredAt >= weekStart && e.occurredAt < weekEnd);
    weeks.push({
      weekStart: toISODate(weekStart),
      weekEnd: toISODate(weekEnd),
      abcCount: inWindow.length,
      highCount: inWindow.filter((e) => e.severity === "high").length,
    });
  }

  const counts = weeks.map((w) => w.abcCount);
  const nonZeroBuckets = counts.filter((c) => c > 0).length;
  const sufficientData = nonZeroBuckets >= 2;

  if (!sufficientData) {
    return { weeks, direction: "insufficient_data", slopeEventsPerWeek: 0, sufficientData };
  }

  const slope = linearRegressionSlope(counts);
  const direction: FrequencyTrendResult["direction"] =
    slope > 0.3 ? "rising" : slope < -0.3 ? "falling" : "stable";

  return { weeks, direction, slopeEventsPerWeek: round2(slope), sufficientData };
}

export function computeRegulationTrend(
  events: readonly { occurredAt: Date; eventType: string }[],
  now: Date,
  buckets: 2 | 3 | 4 = 4,
) {
  const weeks = [];

  for (let i = 0; i < buckets; i++) {
    const weekEnd = addDays(now, -(buckets - i - 1) * 7);
    const weekStart = addDays(now, -(buckets - i) * 7);
    const inWindow = events.filter((e) => e.occurredAt >= weekStart && e.occurredAt < weekEnd);
    const enterCount = inWindow.filter((e) => e.eventType === "regulation_enter_requested").length;
    const exitCount = inWindow.filter((e) => e.eventType === "regulation_exit_requested").length;
    weeks.push({
      weekStart: toISODate(weekStart),
      weekEnd: toISODate(weekEnd),
      enterCount,
      exitCount,
      completedExitRate: enterCount === 0 ? null : round2(Math.min(1, exitCount / enterCount)),
    });
  }

  const enterCounts = weeks.map((w) => w.enterCount);
  const sufficientData = enterCounts.filter((c) => c > 0).length >= 2;
  const slope = sufficientData ? linearRegressionSlope(enterCounts) : 0;
  const direction = !sufficientData
    ? ("insufficient_data" as const)
    : slope > 0.3
      ? ("rising" as const)
      : slope < -0.3
        ? ("falling" as const)
        : ("stable" as const);

  return { weeks, direction, sufficientData };
}

export function computeSeverityCountsFromPatterns(
  patterns: Array<{ patternId: string }>,
  abcEventCount: number,
): { low: number; medium: number; high: number } {
  void patterns;
  if (abcEventCount === 0) return { low: 0, medium: 0, high: 0 };
  return { low: 0, medium: 0, high: 0 };
}

function linearRegressionSlope(ys: readonly number[]): number {
  const n = ys.length;
  if (n < 2) return 0;
  const xMean = (n - 1) / 2;
  const yMean = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let x = 0; x < n; x++) {
    num += (x - xMean) * (ys[x] - yMean);
    den += (x - xMean) ** 2;
  }
  return den === 0 ? 0 : num / den;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
