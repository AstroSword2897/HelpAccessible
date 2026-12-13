/**
 * B5 inference state validation (docs/behavior/INFERENCE_STATE_VALIDATION.md). Synthetic fixtures only.
 * Each test asserts the status, the reason code that decided it, and what may go downstream.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_ANALYTICS_CONFIG } from "../analytics/config";
import type { Inference, Insight } from "../analytics/types";
import { INFERENCE_RULES, type InferenceContext } from "../inferenceEngine";
import type { LearnerProfile, SkillState, SkillStateMap } from "../journey/types";
import type { PatternDetectionMetrics } from "../patternDetection";
import type { MeasurementQuality } from "./measurementQuality";
import {
  INFERENCE_VALIDATOR_VERSION,
  inferenceValidationSchema,
  validateInferenceAgainstState,
  validateInferences,
  type InferenceValidationContext,
} from "./inferenceValidation";

const NOW = new Date("2026-05-28T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const WINDOW = { windowStartMs: NOW.getTime() - 28 * DAY, windowEndMs: NOW.getTime() };

function metrics(overrides: Partial<PatternDetectionMetrics> = {}): PatternDetectionMetrics {
  return {
    windowDays: 28,
    triggerLoops: [],
    recentHigh: 0,
    priorHigh: 0,
    recentTotal: 0,
    priorTotal: 0,
    recentHighRate: null,
    priorHighRate: null,
    topContextTags: [],
    recoveryStats: null,
    recoveryMinutesMedian: null,
    tabletEngagement: { communicationTaps: 0, promptCompletions: 0, promptStarts: 0, regulationRequests: 0, avgCommunicationsPerDay: null },
    recentAvgCommunicationsPerDay: null,
    priorAvgCommunicationsPerDay: null,
    recentAbcEventCount: 6,
    priorAbcEventCount: 6,
    abcEventCount: 12,
    nearMissCommunicationTaps: 0,
    skippedEvents: [],
    severityCounts: { low: 2, medium: 5, high: 5 },
    tabletEventCountInWindow: 10,
    skippedEventCount: 0,
    ...overrides,
  };
}

const LOW_RECOVERY = {
  recoveryRate: 0.1,
  medianRecoveryMs: null,
  unrecoveredCount: 9,
  recoveryConfidence: "medium" as const,
  recoveryConfidenceRuleId: "RC2",
  recoveryConfidenceRationale: null,
  totalHighEvents: 10,
  matchedCount: 1,
};

function pattern(patternId: Insight["patternId"], overrides: Partial<Insight> = {}): Insight {
  return { patternId, severity: "action", confidence: 0.8, title: patternId, summary: patternId, evidence: { windowDays: 28, count: 4 }, ...overrides };
}

function skill(overrides: Partial<SkillState> = {}): SkillState {
  return {
    targetId: 7,
    label: "Request a break",
    domain: "communication",
    phase: "acquisition",
    promptDependencyLevel: "partial",
    masteryMet: false,
    maintainedSince: null,
    consecutiveAccurateSessions: 2,
    consecutivePartialSessions: 6,
    accuracyLast5Sessions: 0.6,
    lastSessionDate: new Date("2026-05-27T10:00:00.000Z"),
    generalizationTrialCount: 0,
    allKnownSettings: true,
    notes: [],
    proposedPhase: "acquisition",
    phaseIsProposal: false,
    ...overrides,
  };
}

function profile(overrides: Partial<LearnerProfile> = {}): LearnerProfile {
  return {
    childId: 1,
    reinforcerCategories: ["social:praise", "tangible:preferred_toy"],
    regulationStrategies: ["deep breaths"],
    knownDifficultyContexts: ["transition"],
    availableSettings: ["home", "park"],
    highAversionTriggers: [],
    updatedAt: new Date("2026-05-01T00:00:00.000Z"),
    ...overrides,
  };
}

function quality(overrides: Partial<MeasurementQuality> = {}): MeasurementQuality {
  return {
    status: "sufficient",
    analysisPeriod: "intervention",
    abstentionReasons: [],
    baselineObservationCount: 0,
    interventionObservationCount: 12,
    excludedBaselineObservationCount: 0,
    baselineComparison: "unavailable",
    skillStateUse: "context_only",
    promptLevelObservations: { full: 0, partial: 0, gesture: 0, independent: 0, unknown: 0 },
    ...overrides,
  };
}

function context(overrides: Partial<InferenceValidationContext> = {}): InferenceValidationContext {
  return {
    insights: [],
    metrics: metrics(),
    config: DEFAULT_ANALYTICS_CONFIG,
    learnerProfile: profile(),
    skillState: new Map(),
    promptLevelDistribution: { full: 0, partial: 0, gesture: 0, independent: 0, unknown: 0 },
    measurementQuality: quality(),
    measurementAbstained: false,
    loadMeta: undefined,
    window: WINDOW,
    now: NOW,
    ...overrides,
  };
}

/** Builds an inference with the producing rule itself, so fixtures match what B4 really emits. */
function build(ruleId: string, ctx: InferenceValidationContext): Inference {
  const rule = INFERENCE_RULES.find((r) => r.id === ruleId)!;
  const inferenceCtx: InferenceContext = {
    insights: [...ctx.insights],
    metrics: ctx.metrics,
    config: ctx.config,
    learnerProfile: ctx.learnerProfile,
    skillState: ctx.skillState,
    promptLevelDistribution: ctx.promptLevelDistribution,
  };
  expect(rule.when(inferenceCtx), `${ruleId} fixture must satisfy the rule`).toBe(true);
  return rule.build(inferenceCtx);
}

const skillMap = (...states: SkillState[]): SkillStateMap => new Map(states.map((s) => [s.targetId, s]));

const r1Context = (overrides: Partial<InferenceValidationContext> = {}) =>
  context({
    insights: [pattern("SEVERITY_RISING"), pattern("LOW_RECOVERY_RATE")],
    metrics: metrics({ recoveryStats: LOW_RECOVERY }),
    ...overrides,
  });

const r2Context = (overrides: Partial<InferenceValidationContext> = {}) =>
  context({
    metrics: metrics({
      triggerLoops: [
        { antecedent: "Loud hallway", behavior: "Cover ears", count: 3, highCount: 1, antecedentNorm: "loud hallway" },
        { antecedent: "Bath time", behavior: "Drop to floor", count: 2, highCount: 0, antecedentNorm: "bath time" },
        { antecedent: "Transition", behavior: "Run", count: 2, highCount: 1, antecedentNorm: "transition" },
      ],
    }),
    ...overrides,
  });

describe("B5 inference state validation", () => {
  it("1. consistent: a prompt-fading inference that matches current, recent skill state is actionable", () => {
    const ctx = context({ skillState: skillMap(skill()) });
    const result = validateInferenceAgainstState({ inference: build("R6", ctx), index: 0, context: ctx });

    expect(result.status).toBe("consistent");
    expect(result.reasonCodes).toEqual([]);
    expect(result.downstream).toBe("actionable");
    expect(result.permittedDownstream).toBe(true);
    expect(result.ruleId).toBe("R6");
    expect(result.inferenceId).toBe("R6:0");
    expect(result.validatorVersion).toBe(INFERENCE_VALIDATOR_VERSION);
    expect(result.supportingEvidence).toContainEqual({ kind: "skill_state", ref: "7.consecutivePartialSessions", value: 6 });
    expect(result.freshness.skillLastSessionAt).toBe("2026-05-27T10:00:00.000Z");
    expect(() => inferenceValidationSchema.parse(result)).not.toThrow();
  });

  it("2. contradicted: newer skill state (independent performance) overrides the streak the inference came from", () => {
    const then = context({ skillState: skillMap(skill()) });
    const inference = build("R6", then);
    const now = context({
      skillState: skillMap(skill({ promptDependencyLevel: "independent", consecutivePartialSessions: 0, consecutiveAccurateSessions: 5, accuracyLast5Sessions: 1 })),
    });
    const result = validateInferenceAgainstState({ inference, index: 0, context: now });

    expect(result.status).toBe("contradicted");
    expect(result.reasonCodes).toContain("SKILL_STATE_CONTRADICTS");
    expect(result.reasonCodes).toContain("RULE_CRITERION_NOT_MET");
    expect(result.conflictingEvidence).toContainEqual({ kind: "skill_state", ref: "7.promptDependencyLevel", value: "independent" });
    expect(result.downstream).toBe("withheld");
    expect(result.permittedDownstream).toBe(false);
  });

  it("3a. uncertain: generalization inference with no settings in the profile to probe", () => {
    const state = skill({ masteryMet: true, phase: "generalization", consecutivePartialSessions: 0, promptDependencyLevel: "independent" });
    const ctx = context({ skillState: skillMap(state), learnerProfile: profile({ availableSettings: [] }) });
    const result = validateInferenceAgainstState({ inference: build("R7", ctx), index: 0, context: ctx });

    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toEqual(["PROFILE_FIELD_EMPTY"]);
    expect(result.missingEvidence).toContain("profile.availableSettings");
    expect(result.downstream).toBe("withheld");
  });

  it("3b. uncertain: an empty difficulty-context list is not evidence of a novel trigger", () => {
    const ctx = r2Context({ learnerProfile: profile({ knownDifficultyContexts: [] }) });
    const inference = build("R2", ctx);
    expect(inference.tags).toContain("NEW_AVERSION_CANDIDATE");
    const result = validateInferenceAgainstState({ inference, index: 0, context: ctx });

    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toEqual(["PROFILE_FIELD_EMPTY"]);
    expect(result.downstream).toBe("withheld");
  });

  it("3c. a missing profile is reported but does not count for or against an inference that does not rely on it", () => {
    const ctx = r2Context({ learnerProfile: null });
    const result = validateInferenceAgainstState({ inference: build("R2", ctx), index: 0, context: ctx });

    expect(result.status).toBe("consistent");
    expect(result.missingEvidence).toContain("PROFILE_MISSING");
  });

  it("3d. uncertain: a profile dated after the evaluation time", () => {
    const ctx = r2Context({ learnerProfile: profile({ updatedAt: new Date("2026-06-30T00:00:00.000Z") }) });
    const result = validateInferenceAgainstState({ inference: build("R2", ctx), index: 0, context: ctx });
    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toContain("PROFILE_TIMESTAMP_INVALID");
  });

  it("4. uncertain, not contradicted: skill state missing for the referenced target", () => {
    const inference = build("R6", context({ skillState: skillMap(skill()) }));
    const result = validateInferenceAgainstState({ inference, index: 0, context: context({ skillState: new Map() }) });

    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toContain("SKILL_STATE_MISSING");
    expect(result.reasonCodes).not.toContain("RULE_CRITERION_NOT_MET");
    expect(result.downstream).toBe("withheld");
  });

  it("4b. uncertain: a skill inference that does not say which target it is about", () => {
    const ctx = context({ skillState: skillMap(skill()) });
    const { skillTargetId: _ignored, ...withoutTarget } = build("R6", ctx);
    const result = validateInferenceAgainstState({ inference: withoutTarget, index: 0, context: ctx });
    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toContain("SKILL_TARGET_UNREFERENCED");
  });

  it("5. uncertain: the partial-prompt streak ended before the analysis window", () => {
    const ctx = context({ skillState: skillMap(skill({ lastSessionDate: new Date("2026-03-01T10:00:00.000Z") })) });
    const result = validateInferenceAgainstState({ inference: build("R6", ctx), index: 0, context: ctx });

    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toEqual(["SKILL_STATE_STALE"]);
    expect(result.freshness.skillLastSessionAt).toBe("2026-03-01T10:00:00.000Z");
    expect(result.freshness.windowStart).toBe(new Date(WINDOW.windowStartMs).toISOString());
    expect(result.downstream).toBe("withheld");
  });

  it("6. uncertain: conflicting pattern evidence (severity rising and easing together) keeps the safety hold", () => {
    const ctx = r1Context();
    const inference = build("R1", ctx);
    const conflicting = { ...ctx, insights: [...ctx.insights, pattern("SEVERITY_EASING")] };
    const result = validateInferenceAgainstState({ inference, index: 0, context: conflicting });

    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toEqual(["CONFLICTING_PATTERN"]);
    expect(result.conflictingEvidence).toContainEqual({ kind: "pattern", ref: "SEVERITY_EASING", value: "action" });
    expect(result.downstream).toBe("safety_hold_only");
    expect(result.permittedDownstream).toBe(true);
    expect(result.requiresHumanReview).toBe(true);
  });

  it("7. uncertain and withheld while measurement abstains, keeping the abstention reason", () => {
    const ctx = r2Context({ measurementQuality: quality({ status: "abstained", abstentionReasons: ["EVENTS_TRUNCATED"] }), measurementAbstained: true });
    const result = validateInferenceAgainstState({ inference: build("R2", ctx), index: 0, context: ctx });

    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toContain("MEASUREMENT_ABSTAINED");
    expect(result.missingEvidence).toContain("measurement:EVENTS_TRUNCATED");
    expect(result.downstream).toBe("withheld");
  });

  it("7b. even a safety inference is withheld during abstention (today's safeguard), with the reason recorded", () => {
    const ctx = r1Context({ measurementQuality: quality({ status: "abstained", abstentionReasons: ["EVENTS_TRUNCATED"] }), measurementAbstained: true });
    const result = validateInferenceAgainstState({ inference: build("R1", ctx), index: 0, context: ctx });
    expect(result.downstream).toBe("withheld");
    expect(result.requiresHumanReview).toBe(true);
    expect(result.reasonCodes).toContain("MEASUREMENT_ABSTAINED");
  });

  it("7c. patterns emptied by abstention are not a contradiction: the result is uncertain, nothing conflicts", () => {
    const inference = build("R1", r1Context());
    const abstaining = r1Context({ insights: [], measurementQuality: quality({ status: "abstained", abstentionReasons: ["EVENTS_TRUNCATED"] }), measurementAbstained: true });
    const result = validateInferenceAgainstState({ inference, index: 0, context: abstaining });
    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toEqual(["MEASUREMENT_ABSTAINED"]);
    expect(result.conflictingEvidence).toEqual([]);
  });

  it("8. a cut-off tablet history is not read as absent Talk: R1 becomes a qualified safety hold", () => {
    const ctx = r1Context({ loadMeta: { eventsTruncated: true, abcEventsTruncated: false } });
    const result = validateInferenceAgainstState({ inference: build("R1", ctx), index: 0, context: ctx });

    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toEqual(["TABLET_EVENTS_TRUNCATED"]);
    expect(result.downstream).toBe("safety_hold_only");
  });

  it("8b. no intervention-period ABC observations leaves behaviour-based inferences unconfirmed", () => {
    const ctx = r2Context({ measurementQuality: quality({ interventionObservationCount: 0 }) });
    const result = validateInferenceAgainstState({ inference: build("R2", ctx), index: 0, context: ctx });
    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toContain("NO_INTERVENTION_OBSERVATIONS");
  });

  it("10. contradicted and withheld: a context-signal inference whose required patterns are no longer present", () => {
    const then = context({ insights: [pattern("HIGH_CONTEXT_TAG_LOAD", { evidence: { windowDays: 28, sampleLabels: ["a"] } }), pattern("HIGH_CONTEXT_TAG_LOAD", { evidence: { windowDays: 28, sampleLabels: ["b"] } })] });
    const inference = build("R4", then);
    const now = context({ insights: [pattern("HIGH_CONTEXT_TAG_LOAD")] });
    const result = validateInferenceAgainstState({ inference, index: 3, context: now });

    expect(result.status).toBe("contradicted");
    expect(result.reasonCodes).toEqual(expect.arrayContaining(["REQUIRED_PATTERN_ABSENT", "RULE_CRITERION_NOT_MET"]));
    expect(result.downstream).toBe("withheld");
    expect(result.inferenceId).toBe("R4:3");
  });

  it("11. several inferences keep their order and each gets its own status", () => {
    const base = r1Context({ skillState: skillMap(skill()) });
    const r1 = build("R1", base);
    const r6 = build("R6", base);
    const r2 = build("R2", r2Context());
    const ctx = {
      ...base,
      metrics: { ...base.metrics, triggerLoops: r2Context().metrics.triggerLoops },
      loadMeta: { eventsTruncated: true, abcEventsTruncated: false },
      skillState: skillMap(skill({ promptDependencyLevel: "independent", consecutivePartialSessions: 0 })),
    };
    const results = validateInferences([r1, r2, r6], ctx);

    expect(results.map((r) => [r.inferenceId, r.status, r.downstream])).toEqual([
      ["R1:0", "uncertain", "safety_hold_only"],
      ["R2:1", "consistent", "actionable"],
      ["R6:2", "contradicted", "withheld"],
    ]);
  });

  it("12. deterministic: identical inputs give identical output", () => {
    const ctx = r1Context({ loadMeta: { eventsTruncated: true, abcEventsTruncated: false } });
    const inference = build("R1", ctx);
    const a = validateInferenceAgainstState({ inference, index: 0, context: ctx });
    const b = validateInferenceAgainstState({ inference: structuredClone(inference), index: 0, context: ctx });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("13. malformed or unknown input is never actionable; an unknown priority-0 concern still holds for review", () => {
    const malformed = validateInferenceAgainstState({ inference: { priority: 9, summary: 3 }, index: 0, context: context() });
    expect(malformed.status).toBe("uncertain");
    expect(malformed.reasonCodes).toEqual(["MALFORMED_INFERENCE"]);
    expect(malformed.ruleId).toBeNull();
    expect(malformed.downstream).toBe("withheld");
    expect(malformed.requiresHumanReview).toBe(true);

    const unknown = { priority: 2, summary: "x", rationale: [], suggestedActions: [], confirmed: false, ruleId: "R99" } as const;
    const u = validateInferenceAgainstState({ inference: unknown, index: 1, context: context() });
    expect(u.reasonCodes).toEqual(["UNKNOWN_RULE"]);
    expect(u.downstream).toBe("withheld");

    const urgentUnknown = validateInferenceAgainstState({ inference: { ...unknown, priority: 0 }, index: 2, context: context() });
    expect(urgentUnknown.downstream).toBe("safety_hold_only");
  });

  it("high-severity concern with low classification confidence is qualified, never dismissed", () => {
    const ctx = r1Context({
      insights: [pattern("SEVERITY_RISING", { confidence: 0.2 }), pattern("LOW_RECOVERY_RATE", { confidence: 0.2 })],
      metrics: metrics({ recoveryStats: { ...LOW_RECOVERY, recoveryConfidence: "low" } }),
    });
    const inference = build("R1", ctx);
    const result = validateInferenceAgainstState({ inference, index: 0, context: ctx });

    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toEqual(["RECOVERY_CONFIDENCE_LOW"]);
    expect(result.downstream).toBe("safety_hold_only");
    expect(result.permittedDownstream).toBe(true);
    expect(result.requiresHumanReview).toBe(true);
    // Validation reports; it never rewrites the inference or its urgency.
    expect(result).not.toHaveProperty("priority");
    expect(inference.priority).toBe(1);
  });

  it("R1 with no recovery measure is uncertain, not consistent", () => {
    const ctx = r1Context();
    const inference = build("R1", ctx);
    const result = validateInferenceAgainstState({ inference, index: 0, context: { ...ctx, metrics: metrics({ recoveryStats: null }) } });
    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toContain("RECOVERY_MEASURE_MISSING");
    expect(result.downstream).toBe("safety_hold_only");
  });

  it("R7: mastery computed but not confirmed is uncertain", () => {
    const state = skill({ masteryMet: true, phase: "generalization", phaseIsProposal: true, consecutivePartialSessions: 0, promptDependencyLevel: "independent" });
    const ctx = context({ skillState: skillMap(state) });
    const result = validateInferenceAgainstState({ inference: build("R7", ctx), index: 0, context: ctx });
    expect(result.status).toBe("uncertain");
    expect(result.reasonCodes).toEqual(["MASTERY_UNCONFIRMED"]);
  });

  it("R7: newer state with enough novel-setting trials contradicts generalization readiness", () => {
    const ready = skill({ masteryMet: true, phase: "generalization", consecutivePartialSessions: 0, promptDependencyLevel: "independent" });
    const inference = build("R7", context({ skillState: skillMap(ready) }));
    const result = validateInferenceAgainstState({ inference, index: 0, context: context({ skillState: skillMap({ ...ready, generalizationTrialCount: 3, allKnownSettings: false }) }) });
    expect(result.status).toBe("contradicted");
    expect(result.reasonCodes).toContain("SKILL_STATE_CONTRADICTS");
  });

  it("evidence carries ids, field names and numbers, never free-text labels or profile values", () => {
    const ctx = r2Context({ learnerProfile: profile({ knownDifficultyContexts: ["transition"], regulationStrategies: ["Grandma's song"] }) });
    const result = validateInferenceAgainstState({ inference: build("R2", ctx), index: 0, context: ctx });
    const serialized = JSON.stringify([result.supportingEvidence, result.conflictingEvidence, result.missingEvidence, result.rationale]);
    for (const text of ["Loud hallway", "loud hallway", "Bath time", "Cover ears", "transition", "Grandma"]) {
      expect(serialized).not.toContain(text);
    }
    expect(result.supportingEvidence).toContainEqual({ kind: "metric", ref: "triggerLoops.qualifyingAntecedentCount", value: 3 });
  });
});
