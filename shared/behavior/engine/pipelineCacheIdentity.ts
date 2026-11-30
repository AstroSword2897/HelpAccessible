import { createHash } from "crypto";
import type { PipelineInput } from "./types";

/** How each PipelineInput field participates in cache identity. */
export type CacheIdentityStrategy = "key" | "dimensions" | "revision" | "exempt";

/**
 * Completeness contract: adding a field to PipelineInput fails TypeScript until
 * this manifest is updated. See pipelineInput.cacheIdentity.test.ts.
 */
export const CACHE_IDENTITY_MANIFEST: Record<
  keyof PipelineInput,
  { strategy: CacheIdentityStrategy; reason: string }
> = {
  childId: { strategy: "key", reason: "Redis key prefix segment" },
  behaviorEvents: { strategy: "revision", reason: "Bumped on ABC ingest" },
  tabletEvents: { strategy: "revision", reason: "Bumped on tablet ingest" },
  windowDays: { strategy: "key", reason: "API supports 7–90 day windows" },
  now: { strategy: "exempt", reason: "Request-time clock; bounded by cache TTL" },
  config: { strategy: "dimensions", reason: "Partial AnalyticsConfig affects thresholds" },
  engineContext: { strategy: "revision", reason: "Completions and apply change cooldowns" },
  outcomeContext: { strategy: "revision", reason: "Snapshot severity context" },
  learnerProfile: { strategy: "revision", reason: "Profile upsert changes inference gating" },
  skillState: { strategy: "revision", reason: "Journey skill state when wired" },
  inferenceRulesPhase4b: { strategy: "dimensions", reason: "Gates R5–R7 inference rules" },
  usePatternRegistry: { strategy: "dimensions", reason: "Registry vs legacy matchers" },
  applyOutcomeFeedback: { strategy: "dimensions", reason: "Outcome calibration path" },
  behaviorDataRevision: { strategy: "key", reason: "Explicit per-child revision in Redis key" },
  loadMeta: { strategy: "dimensions", reason: "Truncation flags appear in metricsDigest" },
  safetyEvaluation: { strategy: "dimensions", reason: "Crisis evaluation never abstains and counts baseline entries" },
};

export function stableHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

/** Fields encoded in cache key dimensions hash (see CACHE_IDENTITY_MANIFEST). */
export function pipelineCacheDimensions(input: PipelineInput): string {
  return stableHash({
    inferenceRulesPhase4b: input.inferenceRulesPhase4b ?? false,
    usePatternRegistry: input.usePatternRegistry ?? true,
    applyOutcomeFeedback: input.applyOutcomeFeedback ?? true,
    config: input.config ?? {},
    loadMeta: input.loadMeta ?? null,
    safetyEvaluation: input.safetyEvaluation ?? false,
  });
}

export function buildPipelineCacheKey(params: {
  prefix: string;
  childId: number;
  behaviorDataRevision: number;
  windowDays: number;
  input: PipelineInput;
}): string {
  const dims = pipelineCacheDimensions(params.input);
  return `${params.prefix}:pipeline:${params.childId}:${params.behaviorDataRevision}:${params.windowDays}:${dims}`;
}
