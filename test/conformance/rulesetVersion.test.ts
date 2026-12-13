/** @vitest-environment node */
/**
 * C-2 F6: every recommendation can be traced to the rule set that produced it.
 *
 * The fingerprint covers everything that decides a recommendation: the pattern → intervention rules
 * (cooldowns, contraindications, guards), the per-intervention toolkit priorities, the outcome-feedback constants
 * and the pattern thresholds. Changing any of them without a new RULESET_VERSION (and its fingerprint) fails here.
 */
import { describe, expect, it } from "vitest";
import { stableHash } from "@shared/behavior/engine/pipelineCacheIdentity";
import { OutcomeCalibration } from "@shared/behavior/engine/outcomeCalibration";
import { DEFAULT_ANALYTICS_CONFIG } from "@shared/behavior/analytics/config";
import { PATTERN_INTERVENTION_MAP } from "@shared/behavior/interventionRules";
import { toolkitPriorityFingerprintInput } from "@shared/behavior/engine/toolkitPriority";
import { RULESET_FINGERPRINTS, RULESET_VERSION } from "@shared/behavior/rulesetVersion";
import { runBehaviorPipeline } from "@shared/behavior/engine/pipeline";
import { GOLDEN_MASTER_FIXTURES, FIXED_NOW } from "@shared/behavior/engine/fixtures/goldenMaster";
import { pipelineCacheKeyForInput, pipelineResultToRecommendations } from "../../server/behaviorPipelineCache";

const currentFingerprint = () =>
  stableHash({
    rules: PATTERN_INTERVENTION_MAP,
    feedback: OutcomeCalibration,
    thresholds: DEFAULT_ANALYTICS_CONFIG,
    // blm-ruleset-10: the canonical importance per intervention (numbers only; approval metadata is not behaviour).
    toolkitPriority: toolkitPriorityFingerprintInput(),
  });

describe("rule-set version (C-2 F6)", () => {
  it("names the current rule configuration: change a rule, bump the version and record its fingerprint", () => {
    expect(RULESET_VERSION).toMatch(/^blm-ruleset-\d+$/);
    expect(RULESET_FINGERPRINTS[RULESET_VERSION], `fingerprint of ${RULESET_VERSION}`).toBe(currentFingerprint());
  });

  it("is on every recommendations response", () => {
    const fixture = GOLDEN_MASTER_FIXTURES[1];
    const result = runBehaviorPipeline({
      childId: 1,
      behaviorEvents: fixture.behaviorEvents,
      tabletEvents: fixture.tabletEvents,
      windowDays: 28,
      now: FIXED_NOW,
      applyOutcomeFeedback: true,
      usePatternRegistry: true,
    });
    expect(pipelineResultToRecommendations(result).rulesetVersion).toBe(RULESET_VERSION);
  });

  it("is part of the pipeline cache key, so a new rule set never reads results cached under the old one", () => {
    const key = pipelineCacheKeyForInput({ childId: 7, behaviorEvents: [], tabletEvents: [], windowDays: 28, behaviorDataRevision: 3 });
    expect(key).toContain(`:${RULESET_VERSION}:`);
  });
});
