/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PipelineResult } from "@shared/behavior/engine/types";

const originalRedisUrl = process.env.REDIS_URL;

beforeEach(() => {
  delete process.env.REDIS_URL;
  vi.resetModules();
});

afterEach(() => {
  if (originalRedisUrl === undefined) {
    delete process.env.REDIS_URL;
  } else {
    process.env.REDIS_URL = originalRedisUrl;
  }
  vi.resetModules();
});

describe("maxOccurredAtMs", () => {
  it("returns 0 for empty event lists", async () => {
    const { maxOccurredAtMs } = await import("./behaviorPipelineCache");
    expect(maxOccurredAtMs([], [])).toBe(0);
  });

  it("returns the maximum valid timestamp across behavior and tablet events", async () => {
    const { maxOccurredAtMs } = await import("./behaviorPipelineCache");
    const early = "2026-05-01T00:00:00.000Z";
    const mid = "2026-05-15T12:00:00.000Z";
    const late = "2026-05-28T18:00:00.000Z";
    expect(
      maxOccurredAtMs(
        [{ occurredAt: mid }, { occurredAt: early }],
        [{ occurredAt: late }, { occurredAt: mid }],
      ),
    ).toBe(new Date(late).getTime());
  });

  it("ignores invalid timestamps when computing max", async () => {
    const { maxOccurredAtMs } = await import("./behaviorPipelineCache");
    const valid = "2026-05-10T00:00:00.000Z";
    expect(
      maxOccurredAtMs(
        [{ occurredAt: "not-a-date" }, { occurredAt: valid }, { occurredAt: null }],
        [{ occurredAt: undefined }, { occurredAt: "" }],
      ),
    ).toBe(new Date(valid).getTime());
  });

  it("returns 0 when all timestamps are invalid", async () => {
    const { maxOccurredAtMs } = await import("./behaviorPipelineCache");
    expect(maxOccurredAtMs([{ occurredAt: "bad" }], [{ occurredAt: {} }])).toBe(0);
  });
});

describe("runBehaviorPipelineCached without REDIS_URL", () => {
  it("succeeds on two consecutive calls (cache bypass)", async () => {
    expect(process.env.REDIS_URL).toBeUndefined();
    const { runBehaviorPipelineCached, pipelineCacheKeyForInput } = await import("./behaviorPipelineCache");

    const input = {
      childId: 42,
      behaviorEvents: [],
      tabletEvents: [],
      now: new Date("2026-05-28T12:00:00.000Z"),
      windowDays: 28,
    };

    const first = await runBehaviorPipelineCached(input);
    const second = await runBehaviorPipelineCached(input);

    expect(first.childId).toBe(42);
    expect(second.childId).toBe(42);
    expect(pipelineCacheKeyForInput({ ...input, windowDays: 28 })).not.toBe(
      pipelineCacheKeyForInput({ ...input, windowDays: 90 }),
    );
    expect(first.computedAt).toBeTruthy();
    expect(second.computedAt).toBeTruthy();
    expect(Array.isArray(first.patterns)).toBe(true);
    expect(Array.isArray(second.recommendations)).toBe(true);
  });
});

describe("pipelineResultToRecommendations", () => {
  function minimalResult(overrides: Partial<PipelineResult> = {}): PipelineResult {
    return {
      childId: 7,
      computedAt: "2026-05-28T12:00:00.000Z",
      windowDays: 28,
      eventWindow: {
        windowDays: 28,
        windowStartMs: 0,
        windowEndMs: 1,
        recentStartMs: 0,
        priorStartMs: -1,
      },
      clinicianReviewRequired: false,
      metrics: {} as PipelineResult["metrics"],
      patterns: [],
      scoredPatterns: [],
      analysis: {} as PipelineResult["analysis"],
      recommendations: [],
      suppressed: [],
      recommendationTrace: [
        {
          ruleId: "SEVERITY_RISING→ENABLE_REGULATION_MODE",
          patternId: "SEVERITY_RISING",
          interventionId: "ENABLE_REGULATION_MODE",
          message: "matched",
        },
      ],
      engineTrace: {
        stageDurationsMs: {
          b1_metrics: 1,
          b1_windowing: 1,
          b2_patternMatch: 1,
          b3_scoring: 1,
          b4_inference: 1,
          b6_recommendations: 1,
          total: 6,
        },
        patternSteps: [],
        recommendationSteps: [],
        humanSummary: "summary",
        warnings: [],
        outcomeImpacts: [],
        clinicianReviewRequired: false,
      },
      metricsDigest: { abcEventCount: 0, tabletEventCount: 0, patternCount: 0 },
      ...overrides,
    };
  }

  it("omits engineTrace by default", async () => {
    const { pipelineResultToRecommendations } = await import("./behaviorPipelineCache");
    const recs = pipelineResultToRecommendations(minimalResult());
    expect(recs.childId).toBe(7);
    expect(recs.trace).toHaveLength(1);
    expect(recs.metricsDigest).toEqual({
      abcEventCount: 0,
      tabletEventCount: 0,
      patternCount: 0,
    });
    expect(recs).not.toHaveProperty("engineTrace");
  });

  it("includes engineTrace when requested", async () => {
    const { pipelineResultToRecommendations } = await import("./behaviorPipelineCache");
    const result = minimalResult();
    const recs = pipelineResultToRecommendations(result, true);
    expect(recs.engineTrace).toEqual(result.engineTrace);
    expect(recs.engineTrace?.humanSummary).toBe("summary");
  });

  it("still omits engineTrace when includeEngineTrace is false", async () => {
    const { pipelineResultToRecommendations } = await import("./behaviorPipelineCache");
    const recs = pipelineResultToRecommendations(minimalResult(), false);
    expect(recs).not.toHaveProperty("engineTrace");
  });
});

describe("cached pipeline envelope", () => {
  it("round-trips through serialize and parse", async () => {
    const { serializeCachedPipelineResult, parseCachedPipelineResult } = await import(
      "@shared/behavior/engine/pipelineCacheEnvelope"
    );
    const { runBehaviorPipeline } = await import("@shared/behavior/engine/pipeline");
    const result = runBehaviorPipeline({
      childId: 1,
      behaviorEvents: [],
      tabletEvents: [],
      now: new Date("2026-05-28T12:00:00.000Z"),
    });
    const raw = serializeCachedPipelineResult(result);
    const parsed = parseCachedPipelineResult(raw);
    expect(parsed?.childId).toBe(result.childId);
    expect(parsed?.clinicianReviewRequired).toBe(result.clinicianReviewRequired);
    expect(parsed?.engineTrace.stageDurationsMs.b1_metrics).toBe(
      result.engineTrace.stageDurationsMs.b1_metrics,
    );
  });

  it("returns null for legacy naked JSON and version mismatch", async () => {
    const { parseCachedPipelineResult } = await import(
      "@shared/behavior/engine/pipelineCacheEnvelope"
    );
    expect(parseCachedPipelineResult('{"childId":1}')).toBeNull();
    expect(
      parseCachedPipelineResult(
        JSON.stringify({
          cacheSchemaVersion: 1,
          pipelineOutputVersion: "old",
          computedAt: "2026-01-01T00:00:00.000Z",
          payload: {},
        }),
      ),
    ).toBeNull();
    expect(parseCachedPipelineResult("not-json")).toBeNull();
  });
});
