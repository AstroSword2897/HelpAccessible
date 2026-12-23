import { z } from "zod";
import type { PipelineResult } from "./types";

// 4: results carry inferenceValidation (B5, 2026-12-12); older payloads lack it and are not served.
export const CURRENT_CACHE_SCHEMA_VERSION = 4;
export const PIPELINE_OUTPUT_VERSION = "2026-12-12";

export const cachedPipelineResultSchema = z.object({
  cacheSchemaVersion: z.number().int(),
  pipelineOutputVersion: z.string(),
  computedAt: z.string(),
  payload: z.unknown(),
});

export type CachedPipelineResult = {
  cacheSchemaVersion: number;
  pipelineOutputVersion: string;
  computedAt: string;
  payload: PipelineResult;
};

export function wrapPipelineResultForCache(
  result: PipelineResult,
): CachedPipelineResult {
  return {
    cacheSchemaVersion: CURRENT_CACHE_SCHEMA_VERSION,
    pipelineOutputVersion: PIPELINE_OUTPUT_VERSION,
    computedAt: result.computedAt,
    payload: result,
  };
}

/** Normalize fields that may be absent on legacy cached payloads. */
export function normalizePipelineResultFromCache(result: PipelineResult): PipelineResult {
  const clinicianReviewRequired =
    result.clinicianReviewRequired ??
    result.engineTrace?.clinicianReviewRequired ??
    false;
  return {
    ...result,
    clinicianReviewRequired,
    engineTrace: {
      ...result.engineTrace,
      clinicianReviewRequired:
        result.engineTrace?.clinicianReviewRequired ?? clinicianReviewRequired,
      stageDurationsMs: {
        ...result.engineTrace.stageDurationsMs,
        b1_metrics:
          result.engineTrace.stageDurationsMs.b1_metrics ??
          result.engineTrace.stageDurationsMs.b1_windowing,
        b1_windowing:
          result.engineTrace.stageDurationsMs.b1_windowing ??
          result.engineTrace.stageDurationsMs.b1_metrics,
      },
    },
  };
}

export function parseCachedPipelineResult(raw: string): PipelineResult | null {
  try {
    const json: unknown = JSON.parse(raw);
    const envelope = cachedPipelineResultSchema.safeParse(json);
    if (envelope.success) {
      if (envelope.data.cacheSchemaVersion !== CURRENT_CACHE_SCHEMA_VERSION) {
        return null;
      }
      const payload = envelope.data.payload as PipelineResult;
      if (!payload?.engineTrace || !payload.metricsDigest) return null;
      return normalizePipelineResultFromCache(payload);
    }
    // Legacy naked payload (pre-envelope) — treat as cache miss
    return null;
  } catch {
    return null;
  }
}

export function serializeCachedPipelineResult(result: PipelineResult): string {
  return JSON.stringify(wrapPipelineResultForCache(result));
}
