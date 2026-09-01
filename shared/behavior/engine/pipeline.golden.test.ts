import { describe, expect, it } from "vitest";
import { runBehaviorPipeline, pipelineResultForGoldenMaster } from "./pipeline";
import { computeBehaviorRecommendations } from "../recommendations";
import { GOLDEN_MASTER_FIXTURES, FIXED_NOW } from "./fixtures/goldenMaster";

describe("golden master — pipeline determinism", () => {
  for (const fixture of GOLDEN_MASTER_FIXTURES) {
    it(`matches stable snapshot for ${fixture.id}`, () => {
      const pipelineResult = runBehaviorPipeline({
        childId: 1,
        behaviorEvents: fixture.behaviorEvents,
        tabletEvents: fixture.tabletEvents,
        now: FIXED_NOW,
        usePatternRegistry: false,
        applyOutcomeFeedback: false,
      });

      const legacyRecs = computeBehaviorRecommendations({
        childId: 1,
        behaviorEvents: fixture.behaviorEvents,
        tabletEvents: fixture.tabletEvents,
        now: FIXED_NOW,
      });

      const golden = pipelineResultForGoldenMaster(pipelineResult);
      expect(golden.patterns).toEqual(legacyRecs.patterns);
      expect(golden.recommendations.map((r) => r.interventionId)).toEqual(
        legacyRecs.recommendations.map((r) => r.interventionId),
      );
      expect(golden.metricsDigest).toEqual(legacyRecs.metricsDigest);
    });
  }

  it("same input produces identical output on repeat", () => {
    const fixture = GOLDEN_MASTER_FIXTURES[1];
    const a = pipelineResultForGoldenMaster(
      runBehaviorPipeline({
        childId: 1,
        behaviorEvents: fixture.behaviorEvents,
        tabletEvents: fixture.tabletEvents,
        now: FIXED_NOW,
      }),
    );
    const b = pipelineResultForGoldenMaster(
      runBehaviorPipeline({
        childId: 1,
        behaviorEvents: fixture.behaviorEvents,
        tabletEvents: fixture.tabletEvents,
        now: FIXED_NOW,
      }),
    );
    expect(a).toEqual(b);
  });

  it("caregiver golden projection excludes clinicianReviewRequired", () => {
    const fixture = GOLDEN_MASTER_FIXTURES[0];
    const result = runBehaviorPipeline({
      childId: 1,
      behaviorEvents: fixture.behaviorEvents,
      tabletEvents: fixture.tabletEvents,
      now: FIXED_NOW,
    });
    const golden = pipelineResultForGoldenMaster(result);
    expect(result.clinicianReviewRequired).toBeDefined();
    expect(golden).not.toHaveProperty("clinicianReviewRequired");
  });
});
