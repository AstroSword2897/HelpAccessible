/**
 * Behavioral learning production flags.
 * Flag availability is not clinical approval (F-clinical remains a separate gate).
 */

export type BehaviorWindowLoaderMode = "legacy" | "shadow" | "active";

function parseFlag(value: string | undefined, defaultOn: boolean): boolean {
  const v = value?.trim().toLowerCase();
  if (v === "0" || v === "false" || v === "off") return false;
  if (v === "1" || v === "true" || v === "on") return true;
  return defaultOn;
}

export function getBehaviorWindowLoaderMode(): BehaviorWindowLoaderMode {
  const raw = process.env.BEHAVIOR_WINDOW_LOADER?.trim().toLowerCase();
  if (raw === "shadow" || raw === "active" || raw === "legacy") return raw;
  const auxel = process.env.AUXEL_ENV?.trim().toLowerCase();
  if (auxel === "staging") return "shadow";
  return "legacy";
}

/** Default cap before B1 profiling; clamped by MIN/MAX from load tests. */
export const BEHAVIOR_PIPELINE_MIN_EVENTS = 500;
export const BEHAVIOR_PIPELINE_MAX_EVENTS_HARD = 15_000;
export const BEHAVIOR_PIPELINE_DEFAULT_EVENTS = 8_000;

export function getBehaviorPipelineMaxEvents(): number {
  const parsed = Number(process.env.BEHAVIOR_PIPELINE_MAX_EVENTS);
  const configured = Number.isFinite(parsed) && parsed > 0 ? parsed : BEHAVIOR_PIPELINE_DEFAULT_EVENTS;
  return Math.min(
    BEHAVIOR_PIPELINE_MAX_EVENTS_HARD,
    Math.max(BEHAVIOR_PIPELINE_MIN_EVENTS, Math.floor(configured)),
  );
}

export function getBehaviorAbcRateLimitPerMinute(): number {
  const parsed = Number(process.env.BEHAVIOR_ABC_RATE_LIMIT_PER_MINUTE);
  if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed);
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return 10_000;
  return 30;
}

export function getBehaviorRecommendationRateLimitPerMinute(): number {
  const parsed = Number(process.env.BEHAVIOR_RECOMMENDATION_RATE_LIMIT_PER_MINUTE);
  if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed);
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return 10_000;
  return 120;
}

export function getBehaviorChildRateLimitPerMinute(): number {
  const parsed = Number(process.env.BEHAVIOR_CHILD_RATE_LIMIT_PER_MINUTE);
  if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed);
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return 10_000;
  return 60;
}

export function behaviorRateLimitRequiresRedis(): boolean {
  return process.env.NODE_ENV !== "test" && !process.env.VITEST;
}

/** Apply idempotency key retention (replay-protection only — not clinical retention). */
export const APPLY_IDEMPOTENCY_RETENTION_DAYS = 90;

export const BEHAVIOR_MAINTENANCE_ADVISORY_NS = 0xbe11;

export function readBehaviorSafetyFlags() {
  return {
    windowLoader: getBehaviorWindowLoaderMode(),
    pipelineMaxEvents: getBehaviorPipelineMaxEvents(),
    abcRateLimitPerMinute: getBehaviorAbcRateLimitPerMinute(),
    recommendationRateLimitPerMinute: getBehaviorRecommendationRateLimitPerMinute(),
  };
}
