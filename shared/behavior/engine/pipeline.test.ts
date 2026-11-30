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

  it("sets clinicianReviewRequired on action severity at top level and in trace", () => {
    const result = runBehaviorPipeline({
      childId: 1,
      ...severityRisingCase,
      now: FIXED_NOW,
    });
    const hasAction = result.patterns.some((p) => p.severity === "action");
    if (hasAction) {
      expect(result.engineTrace.clinicianReviewRequired).toBe(true);
      expect(result.clinicianReviewRequired).toBe(true);
    }
  });

  it("dual-writes b1_metrics and deprecated b1_windowing timers", () => {
    const result = runBehaviorPipeline({
      childId: 1,
      ...escapeLoopCase,
      now: FIXED_NOW,
    });
    const stages = result.engineTrace.stageDurationsMs;
    expect(stages.b1_metrics).toBe(stages.b1_windowing);
    expect(typeof stages.b1_metrics).toBe("number");
  });

  it("serializes warnings as stable codes only", () => {
    const result = runBehaviorPipeline({
      childId: 1,
      behaviorEvents: [
        {
          id: 1,
          childId: 1,
          occurredAt: "not-a-date" as unknown as Date,
          antecedent: "a",
          behavior: "b",
          consequence: "c",
          severity: "low",
          contextTags: [],
          notes: null,
          durationMs: null,
          endedAt: null,
          settingFamiliarity: "known",
          personFamiliarity: "known",
          analysisPeriod: "intervention",
          createdAt: new Date(),
        },
      ],
      tabletEvents: [],
      now: FIXED_NOW,
      learnerProfile: { reinforcerCategories: ["social:praise"], regulationStrategies: [] },
    });
    expect(result.engineTrace.warnings).toContain("PROFILE_INCOMPLETE");
    expect(result.engineTrace.warnings).toContain("EVENTS_SKIPPED");
    for (const code of result.engineTrace.warnings) {
      expect([
        "PROFILE_INCOMPLETE",
        "EVENTS_SKIPPED",
        "EVENTS_TRUNCATED",
        "NO_INTERVENTION_OBSERVATIONS",
      ]).toContain(code);
    }
    expect(result.analysis.meta.skippedEventCount).toBeGreaterThan(0);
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

  it("completion_boost_case: the completed plan item is practising; pattern confidence is unchanged (C-2 §3.1)", () => {
    const base = {
      childId: 1,
      ...severity_rising_regulation_case,
      now: FIXED_NOW,
      applyOutcomeFeedback: true,
    };
    // ADR-019 / Package 2: only a care-plan item can be practising, so the scenario puts it in the plan.
    const inPlan = {
      ENABLE_REGULATION_MODE: {
        appliedAt: new Date("2026-05-20T10:00:00Z").toISOString(),
        reviewDate: new Date("2026-06-10T10:00:00Z").toISOString(),
        goalText: "Offer regulation mode before escalation occurs.",
      },
    };
    const quiet = runBehaviorPipeline({ ...base, engineContext: { now: FIXED_NOW } });
    const result = runBehaviorPipeline({
      ...base,
      engineContext: { ...completion_boost_case.engineContext, carePlanByIntervention: inPlan, now: FIXED_NOW },
    });
    const notInPlan = runBehaviorPipeline({ ...base, engineContext: { ...completion_boost_case.engineContext, now: FIXED_NOW } });

    const reg = result.recommendations.find((r) => r.interventionId === "ENABLE_REGULATION_MODE");
    expect(reg?.feedback).toMatchObject({ status: "practising" });
    // The same completion without a plan item records an attempt only: the idea stays new.
    expect(notInPlan.recommendations.find((r) => r.interventionId === "ENABLE_REGULATION_MODE")?.feedback).toMatchObject({
      status: "new",
    });
    expect(result.scoredPatterns.map((p) => p.engineConfidence)).toEqual(quiet.scoredPatterns.map((p) => p.engineConfidence));
  });

  it("neglect_escalation_case: the stalled intervention steps back with a barriers prompt, and the trace says why", () => {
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
    const reg = result.recommendations.find((r) => r.interventionId === "ENABLE_REGULATION_MODE");
    expect(reg?.feedback).toMatchObject({ status: "stalled", reviewPrompt: "barriers" });
    expect(reg?.trace.some((step) => step.message.includes("stalled"))).toBe(true);
  });
});

describe("pipeline performance budget", () => {
  it("200 ABC + 200 tablet events median ≤ 100ms after warm-up", () => {
    const perf = buildPerfCase(200);
    const input = {
      childId: 1,
      behaviorEvents: perf.behaviorEvents,
      tabletEvents: perf.tabletEvents,
      now: FIXED_NOW,
    };
    for (let i = 0; i < 5; i++) {
      runBehaviorPipeline(input);
    }
    const samples: number[] = [];
    for (let i = 0; i < 20; i++) {
      const result = runBehaviorPipeline(input);
      samples.push(result.engineTrace.stageDurationsMs.total);
    }
    samples.sort((a, b) => a - b);
    const median = samples[Math.floor(samples.length / 2)] ?? samples[samples.length - 1];
    if (median > 100) {
      console.log("perf samples (ms):", samples);
    }
    expect(median).toBeLessThanOrEqual(100);
  });
});

describe("measurement quality and abstention", () => {
  it("withholds recommendations when the loaded event window is truncated", () => {
    const input = {
      childId: 1,
      ...severityRisingCase,
      now: FIXED_NOW,
    };
    const truncated = runBehaviorPipeline({
      ...input,
      loadMeta: {
        eventsTruncated: true,
        abcEventsTruncated: true,
        eventsLoadedAbc: 8,
        eventsInWindowAbc: 12,
        eventsLoadedTablet: 0,
        eventsInWindowTablet: 0,
      },
    });
    expect(truncated.recommendations).toEqual([]);
    expect(truncated.patterns).toEqual([]);
    expect(truncated.measurementQuality.status).toBe("abstained");
    expect(truncated.measurementQuality.abstentionReasons).toContain("EVENTS_TRUNCATED");
    expect(truncated.engineTrace.clinicianReviewRequired).toBe(false);
    expect(truncated.engineTrace.warnings).toContain("EVENTS_TRUNCATED");
    expect(truncated.metricsDigest.eventsTruncated).toBe(true);
  });

  it("keeps baseline observations out of current intervention recommendations", () => {
    const baselineOnly = severityRisingCase.behaviorEvents.map((event) => ({
      ...event,
      analysisPeriod: "baseline" as const,
    }));
    const result = runBehaviorPipeline({
      childId: 1,
      behaviorEvents: baselineOnly,
      tabletEvents: [],
      now: FIXED_NOW,
    });

    // Owner review of #278 (2026-11-21): no intervention-period entries is a warning, not abstention. Baseline entries
    // still never count, so nothing is detected or recommended from them.
    expect(result.recommendations).toEqual([]);
    expect(result.patterns).toEqual([]);
    expect(result.engineTrace.warnings).toContain("NO_INTERVENTION_OBSERVATIONS");
    expect(result.measurementQuality).toMatchObject({
      status: "sufficient",
      abstentionReasons: [],
      baselineObservationCount: 3,
      interventionObservationCount: 0,
      baselineComparison: "available_not_used_for_eligibility",
      skillStateUse: "context_only",
    });
  });

  it("uses intervention observations without allowing skill state to change eligibility", () => {
    const input = {
      childId: 1,
      ...escapeLoopCase,
      now: FIXED_NOW,
      inferenceRulesPhase4b: false,
    };
    const withoutSkillState = runBehaviorPipeline(input);
    const withSkillState = runBehaviorPipeline({
      ...input,
      skillState: new Map([
        [
          1,
          {
            skillTargetId: 1,
            promptDependencyLevel: "independent" as const,
            masteryMet: true,
            generalizationTrialCount: 5,
            allKnownSettings: true,
          } as never,
        ],
      ]),
    });

    expect(withSkillState.recommendations).toEqual(withoutSkillState.recommendations);
    expect(withSkillState.measurementQuality.skillStateUse).toBe("context_only");
  });
});
