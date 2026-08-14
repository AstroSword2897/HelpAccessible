/**
 * Soft cache only for behavior pipeline results.
 *
 * Recommendations are **derived** from SoT inputs (behavior_events, tablet_events,
 * care-plan completions, etc.). Redis must never be treated as the system of record.
 * See docs/adr/003-behavior-recommendations-derived.md.
 * On cache miss, `runBehaviorPipeline` recomputes from inputs.
 */
import Redis from "ioredis";
import type { BehaviorRecommendations } from "@shared/behavior/recommendations";
import type { PipelineInput } from "@shared/behavior/engine/types";
import { runBehaviorPipeline } from "@shared/behavior/engine/pipeline";
import type { PipelineResult } from "@shared/behavior/engine/types";

const REDIS_PREFIX = process.env.REDIS_PREFIX?.trim() || "auxel";
const DEFAULT_TTL_SEC = Number(process.env.PIPELINE_CACHE_TTL_SEC ?? 600);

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

function cacheKey(childId: number, maxOccurredAtMs: number): string {
  return `${REDIS_PREFIX}:pipeline:${childId}:${maxOccurredAtMs}`;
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

export async function getCachedPipelineResult(
  childId: number,
  maxAt: number,
): Promise<PipelineResult | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    if (redis.status !== "ready") await redis.connect();
    const raw = await redis.get(cacheKey(childId, maxAt));
    if (!raw) return null;
    return JSON.parse(raw) as PipelineResult;
  } catch {
    return null;
  }
}

export async function setCachedPipelineResult(
  childId: number,
  maxAt: number,
  result: PipelineResult,
  ttlSec = DEFAULT_TTL_SEC,
): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    if (redis.status !== "ready") await redis.connect();
    await redis.set(cacheKey(childId, maxAt), JSON.stringify(result), "EX", ttlSec);
  } catch {
    /* no-op */
  }
}

export async function invalidatePipelineCache(childId: number): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    if (redis.status !== "ready") await redis.connect();
    const pattern = `${REDIS_PREFIX}:pipeline:${childId}:*`;
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", pattern, "COUNT", 50);
      cursor = next;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== "0");
  } catch {
    /* no-op */
  }
}

export async function runBehaviorPipelineCached(input: PipelineInput): Promise<PipelineResult> {
  const maxAt = maxOccurredAtMs(input.behaviorEvents, input.tabletEvents);
  const cached = await getCachedPipelineResult(input.childId, maxAt);
  if (cached) return cached;

  const result = runBehaviorPipeline(input);
  await setCachedPipelineResult(input.childId, maxAt, result);
  return result;
}

export function pipelineResultToRecommendations(
  result: PipelineResult,
  includeEngineTrace?: boolean,
): BehaviorRecommendations {
  return {
    childId: result.childId,
    computedAt: result.computedAt,
    windowDays: result.windowDays,
    patterns: result.patterns,
    recommendations: result.recommendations,
    suppressed: result.suppressed,
    trace: result.recommendationTrace,
    metricsDigest: result.metricsDigest,
    ...(includeEngineTrace ? { engineTrace: result.engineTrace } : {}),
  };
}
