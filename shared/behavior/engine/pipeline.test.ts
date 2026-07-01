import { describe, expect, it } from "vitest";
import { runBehaviorPipeline } from "./pipeline";
import { buildPerfCase, escapeLoopCase, severityRisingCase, FIXED_NOW } from "./fixtures/goldenMaster";
import {
  escape_maintained_fct_case,
  severity_rising_regulation_case,
  low_recovery_quiet_space_case,
  completion_boost_case,
  neglect_escalation_case,
} from "./fixtures/clinical";

describe("pipeline trace completeness", () => {
  it("links scored patterns to B6 ruleIds", () => {
    const result = runBehaviorPipeline({
      childId: 1,
      behaviorEvents: escapeLoopCase.behaviorEvents,
      tabletEvents: escapeLoopCase.tabletEvents,
      now: FIXED_NOW,
    });

    for (const step of result.engineTrace.patternSteps) {
      expect(step.instanceKey).toBeTruthy();
      expect(step.citationKey).toBeTruthy();
      expect(step.evidenceLevel).toMatch(/strong|moderate|emerging/);
    }

    for (const rec of result.recommendations) {
      expect(rec.trace.length).toBeGreaterThan(0);
      for (const step of rec.trace) {
        expect(step.ruleId).toContain("→");
        expect(rec.triggeredByPatterns.length).toBeGreaterThan(0);
      }
    }
  });

  it("sets clinicianReviewRequired on action severity", () => {
    const result = runBehaviorPipeline({
      childId: 1,
      ...severityRisingCase,
      now: FIXED_NOW,
    });
    const hasAction = result.patterns.some((p) => p.severity === "action");
    if (hasAction) {
      expect(result.engineTrace.clinicianReviewRequired).toBe(true);
    }
  });

  it("includes humanSummary", () => {
    const result = runBehaviorPipeline({
      childId: 1,
      ...escapeLoopCase,
      now: FIXED_NOW,
    });
    expect(result.engineTrace.humanSummary.length).toBeGreaterThan(10);
  });
});

describe("clinical scenario smoke tests", () => {
  it("escape_maintained_fct_case recommends visual schedule or FCT pairing", () => {
    const result = runBehaviorPipeline({
      childId: 1,
      ...escape_maintained_fct_case,
      now: FIXED_NOW,
      usePatternRegistry: true,
    });
    const ids = result.recommendations.map((r) => r.interventionId);
    expect(
      ids.some((id) =>
        ["PRE_TRANSITION_VISUAL_SCHEDULE", "PAIR_ESCAPE_LOOP_WITH_REQUESTING"].includes(id),
      ),
    ).toBe(true);
  });

  it("severity_rising_regulation_case recommends regulation or complexity reduction", () => {
    const result = runBehaviorPipeline({
      childId: 1,
      ...severity_rising_regulation_case,
      now: FIXED_NOW,
      usePatternRegistry: true,
    });
    const ids = result.recommendations.map((r) => r.interventionId);
    expect(
      ids.some((id) => ["REDUCE_TABLET_COMPLEXITY", "ENABLE_REGULATION_MODE"].includes(id)),
    ).toBe(true);
  });

  it("low_recovery_quiet_space_case recommends recovery interventions", () => {
    const result = runBehaviorPipeline({
      childId: 1,
      ...low_recovery_quiet_space_case,
      now: FIXED_NOW,
      usePatternRegistry: true,
    });
    const ids = result.recommendations.map((r) => r.interventionId);
    expect(
      ids.some((id) =>
        ["PREPARE_QUIET_SPACE", "PRACTICE_COMMUNICATION_PHRASES", "ENABLE_REGULATION_MODE"].includes(
          id,
        ),
      ),
    ).toBe(true);
  });

  it("completion_boost_case shows outcome impact in trace", () => {
    const result = runBehaviorPipeline({
      childId: 1,
      ...severity_rising_regulation_case,
      now: FIXED_NOW,
      engineContext: {
        ...completion_boost_case.engineContext,
        now: FIXED_NOW,
      },
      applyOutcomeFeedback: true,
    });
    expect(result.engineTrace.outcomeImpacts.some((i) => i.kind === "completion_boost")).toBe(true);
  });

  it("neglect_escalation_case shows neglect cap in trace", () => {
    const result = runBehaviorPipeline({
      childId: 1,
      ...severity_rising_regulation_case,
      now: FIXED_NOW,
      engineContext: {
        ...neglect_escalation_case.engineContext,
        now: FIXED_NOW,
      },
      applyOutcomeFeedback: true,
    });
    expect(result.engineTrace.outcomeImpacts.some((i) => i.kind === "neglect_cap")).toBe(true);
  });
});

describe("pipeline performance budget", () => {
  it("200 ABC + 200 tablet events under 80ms p95", () => {
    const perf = buildPerfCase(200);
    const samples: number[] = [];
    for (let i = 0; i < 20; i++) {
      const result = runBehaviorPipeline({
        childId: 1,
        behaviorEvents: perf.behaviorEvents,
        tabletEvents: perf.tabletEvents,
        now: FIXED_NOW,
      });
      samples.push(result.engineTrace.stageDurationsMs.total);
    }
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.floor(samples.length * 0.95)] ?? samples[samples.length - 1];
    expect(p95).toBeLessThan(80);
  });
});
