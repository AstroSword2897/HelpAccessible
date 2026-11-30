import { describe, expect, it } from "vitest";
import type { PipelineInput } from "./types";
import {
  CACHE_IDENTITY_MANIFEST,
  pipelineCacheDimensions,
  buildPipelineCacheKey,
} from "./pipelineCacheIdentity";

const emptyInput = (): PipelineInput => ({
  childId: 1,
  behaviorEvents: [],
  tabletEvents: [],
  windowDays: 28,
});

describe("CACHE_IDENTITY_MANIFEST completeness", () => {
  it("covers every PipelineInput key", () => {
    const empty = emptyInput();
    const runtimeKeys = Object.keys(empty) as Array<keyof PipelineInput>;
    for (const key of runtimeKeys) {
      expect(CACHE_IDENTITY_MANIFEST[key], `missing manifest for ${key}`).toBeDefined();
    }
    for (const key of Object.keys(CACHE_IDENTITY_MANIFEST) as Array<keyof PipelineInput>) {
      expect(
        key in empty ||
          key === "now" ||
          key === "config" ||
          key === "engineContext" ||
          key === "outcomeContext" ||
          key === "learnerProfile" ||
          key === "skillState" ||
          key === "inferenceRulesPhase4b" ||
          key === "usePatternRegistry" ||
          key === "applyOutcomeFeedback" ||
          key === "behaviorDataRevision" ||
          key === "loadMeta" ||
          key === "safetyEvaluation",
      ).toBe(true);
    }
  });

  it("changes dimensions hash when a dimensions field changes", () => {
    const base = emptyInput();
    const a = pipelineCacheDimensions(base);
    expect(pipelineCacheDimensions({ ...base, inferenceRulesPhase4b: true })).not.toBe(a);
    expect(pipelineCacheDimensions({ ...base, usePatternRegistry: false })).not.toBe(a);
    expect(pipelineCacheDimensions({ ...base, applyOutcomeFeedback: false })).not.toBe(a);
    expect(pipelineCacheDimensions({ ...base, config: { windowDays: 14 } })).not.toBe(a);
    expect(
      pipelineCacheDimensions({
        ...base,
        loadMeta: {
          eventsTruncated: true,
          abcEventsTruncated: true,
          eventsLoadedAbc: 1,
          eventsInWindowAbc: 2,
          eventsLoadedTablet: 0,
          eventsInWindowTablet: 0,
        },
      }),
    ).not.toBe(a);
    expect(pipelineCacheDimensions({ ...base, safetyEvaluation: true })).not.toBe(a);
  });

  it("puts windowDays and revision in the cache key, not only maxAt", () => {
    const input = emptyInput();
    const k28 = buildPipelineCacheKey({
      prefix: "auxel",
      childId: 1,
      behaviorDataRevision: 0,
      windowDays: 28,
      input,
    });
    const k90 = buildPipelineCacheKey({
      prefix: "auxel",
      childId: 1,
      behaviorDataRevision: 0,
      windowDays: 90,
      input,
    });
    const kRev = buildPipelineCacheKey({
      prefix: "auxel",
      childId: 1,
      behaviorDataRevision: 1,
      windowDays: 28,
      input,
    });
    expect(k28).not.toBe(k90);
    expect(k28).not.toBe(kRev);
    expect(k28).toContain(":28:");
    expect(k90).toContain(":90:");
  });
});
