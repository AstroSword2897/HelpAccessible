/**
 * Soft cache only for behavior pipeline results.
 *
 * Recommendations are **derived** from SoT inputs (behavior_events, tablet_events,
 * care-plan completions, etc.). Redis must never be treated as the system of record.
 * On cache miss, `runBehaviorPipeline` recomputes from inputs.
 */
import Redis from "ioredis";
import type { BehaviorRecommendations } from "@shared/behavior/recommendations";
import type { PipelineInput } from "@shared/behavior/engine/types";
import { buildPipelineCacheKey } from "@shared/behavior/engine/pipelineCacheIdentity";
import { RULESET_VERSION } from "@shared/behavior/rulesetVersion";
import type { PipelineResult } from "@shared/behavior/engine/types";
import {
  parseCachedPipelineResult,
  serializeCachedPipelineResult,
} from "@shared/behavior/engine/pipelineCacheEnvelope";
import { runBehaviorPipeline } from "@shared/behavior/engine/pipeline";
import {
  recordBehaviorPipelineCacheHit,
  recordBehaviorPipelineCacheMiss,
  recordBehaviorPipelineDuration,
  recordBehaviorPipelineError,
  recordBehaviorPipelineRun,
  recordBehaviorEventsTruncated,
  recordBehaviorCacheRedisUnavailable,
  withSpan,
} from "./observability/metrics";

const REDIS_PREFIX = process.env.REDIS_PREFIX?.trim() || "auxel";
export const DEFAULT_PIPELINE_CACHE_TTL_SEC = 600;
const DEFAULT_TTL_SEC = Number(process.env.PIPELINE_CACHE_TTL_SEC ?? DEFAULT_PIPELINE_CACHE_TTL_SEC);

let redisClient: Redis | null | undefined;

function getRedis(): Redis | null {
  if (redisClient !== undefined) return redisClient;
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    redisClient = null;
    return null;
  }
  redisClient = new Redis(url, { maxRetriesPerRequest: 1, lazyConnect: true });
  redisClient.on("error", () => {
    /* graceful degrade */
  });
  return redisClient;
}

// C-2 F6: a new rule set never reads results cached under the old one.
const PIPELINE_KEY_PREFIX = `${REDIS_PREFIX}:${RULESET_VERSION}`;

export function pipelineCacheKeyForInput(input: PipelineInput): string {
  return buildPipelineCacheKey({
    prefix: PIPELINE_KEY_PREFIX,
    childId: input.childId,
    behaviorDataRevision: input.behaviorDataRevision ?? 0,
    windowDays: input.windowDays ?? 28,
    input,
  });
}

export function maxOccurredAtMs(
  behaviorEvents: { occurredAt: unknown }[],
  tabletEvents: { occurredAt: unknown }[],
): number {
  let max = 0;
  for (const e of [...behaviorEvents, ...tabletEvents]) {
    const ms = new Date(String(e.occurredAt ?? "")).getTime();
    if (Number.isFinite(ms) && ms > max) max = ms;
  }
  return max;
}

export async function getCachedPipelineResult(key: string): Promise<PipelineResult | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    if (redis.status !== "ready") await redis.connect();
    const raw = await redis.get(key);
    if (!raw) return null;
    return parseCachedPipelineResult(raw);
  } catch {
    recordBehaviorCacheRedisUnavailable();
    return null;
  }
}

export async function setCachedPipelineResult(
  key: string,
  result: PipelineResult,
  ttlSec = DEFAULT_TTL_SEC,
): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    if (redis.status !== "ready") await redis.connect();
    await redis.set(key, serializeCachedPipelineResult(result), "EX", ttlSec);
  } catch {
    recordBehaviorCacheRedisUnavailable();
  }
}

export async function invalidatePipelineCache(childId: number): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    if (redis.status !== "ready") await redis.connect();
    // READY-1: the same prefix the keys are written under. Before, this omitted the rule-set segment, matched no key,
    // and left a child's cached recommendations in place until they expired.
    const pattern = `${PIPELINE_KEY_PREFIX}:pipeline:${childId}:*`;
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", pattern, "COUNT", 50);
      cursor = next;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== "0");
  } catch {
    recordBehaviorCacheRedisUnavailable();
  }
}

export async function runBehaviorPipelineCached(input: PipelineInput): Promise<PipelineResult> {
  const key = pipelineCacheKeyForInput(input);
  const cached = await getCachedPipelineResult(key);
  if (cached) {
    recordBehaviorPipelineCacheHit();
    return cached;
  }
  recordBehaviorPipelineCacheMiss();
  recordBehaviorPipelineRun();
  const started = performance.now();
  try {
    const result = await withSpan("behavior.pipeline.run", {
      "child.id": String(input.childId),
      window_days: String(input.windowDays ?? 28),
      cache_hit: "false",
      events_truncated: String(Boolean(input.loadMeta?.eventsTruncated)),
    }, async () => runBehaviorPipeline(input));
    recordBehaviorPipelineDuration(performance.now() - started);
    if (input.loadMeta?.eventsTruncated) recordBehaviorEventsTruncated();
    await setCachedPipelineResult(key, result);
    return result;
  } catch (error) {
    recordBehaviorPipelineError();
    throw error;
  }
}

export function pipelineResultToRecommendations(
  result: PipelineResult,
  includeEngineTrace?: boolean,
): BehaviorRecommendations {
  return {
    childId: result.childId,
    rulesetVersion: RULESET_VERSION,
    computedAt: result.computedAt,
    windowDays: result.windowDays,
    patterns: result.patterns,
    recommendations: result.recommendations,
    suppressed: result.suppressed,
    trace: result.recommendationTrace,
    metricsDigest: result.metricsDigest,
    clinicianReviewRequired: result.clinicianReviewRequired,
    measurementQuality: result.measurementQuality,
    ...(includeEngineTrace ? { engineTrace: withoutInferenceValidation(result.engineTrace) } : {}),
  };
}

/**
 * B5 results describe inferences, which never reach caregivers (P0-7, ADR-019). They stay in the pipeline result
 * for internal audit and are left out of the recommendations response, which any reader of the child can request.
 */
function withoutInferenceValidation(trace: PipelineResult["engineTrace"]): PipelineResult["engineTrace"] {
  const { inferenceValidation: _omitted, ...rest } = trace;
  return rest;
}
