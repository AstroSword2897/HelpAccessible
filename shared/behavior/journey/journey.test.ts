import { describe, expect, it } from "vitest";
import { DEFAULT_ANALYTICS_CONFIG } from "../analytics/config";
import { deriveFunctionHypothesis } from "./functionHypothesis";
import { computeSkillStateMap } from "./skillState";
import { evaluateAllProgressionGates } from "./progression";
import { generatePersonalizedFeedback, selectNextSteps } from "./feedback";
import { buildLearnerJourneyResult } from "./index";
import type { LearnerProfile, SkillSessionLog, SkillTarget } from "./types";
import type { Inference } from "../analytics/types";

const NOW = new Date("2026-06-10T12:00:00.000Z");

const profile: LearnerProfile = {
  childId: 1,
  reinforcerCategories: ["edible:cracker"],
  regulationStrategies: ["weighted blanket"],
  knownDifficultyContexts: ["math task"],
  availableSettings: ["home:kitchen", "school:gym"],
  highAversionTriggers: ["math task"],
  updatedAt: NOW,
};

describe("journey T1 GATE_PROMPT_REDUCED", () => {
  it("blocks independence probe when last sessions are full prompt", () => {
    const target: SkillTarget = {
      id: 1,
      childId: 1,
      domain: "communication",
      label: "request break",
      masteryCriteria: { consecutiveSessions: 3, accuracyThreshold: 0.8, promptLevel: "partial" },
      maintainedSince: null,
      createdAt: NOW,
      archivedAt: null,
    };
    const sessions: SkillSessionLog[] = [1, 2, 3].map((i) => ({
      id: i,
      childId: 1,
      skillTargetId: 1,
      occurredAt: new Date(NOW.getTime() - i * 86400000),
      promptLevel: "full" as const,
      responseCorrect: true,
      settingFamiliarity: "known" as const,
      personFamiliarity: "known" as const,
      reinforcerUsed: null,
      notes: null,
    }));

    const map = computeSkillStateMap([target], sessions, NOW);
    const state = map.get(1)!;
    const gates = evaluateAllProgressionGates(map, [], profile);
    const promptGate = gates.find((g) => g.gateId === "GATE_PROMPT_REDUCED");
    expect(promptGate?.passed).toBe(false);
    expect(state.consecutivePartialSessions).toBe(0);
  });
});

describe("journey T2 reinforcer constrained", () => {
  it("uses profile reinforcer only", () => {
    const feedback = generatePersonalizedFeedback({
      childId: 1,
      analysisResult: {
        childId: 1,
        insights: [
          {
            patternId: "HIGH_PROMPT_DEPENDENCY",
            severity: "watch",
            confidence: 0.8,
            title: "t",
            summary: "s",
            evidence: { windowDays: 28 },
          },
        ],
        inferences: [],
        skippedEvents: [],
        meta: {
          windowDays: 28,
          windowStart: NOW.toISOString(),
          windowEnd: NOW.toISOString(),
          totalEventsProcessed: 1,
          skippedEventCount: 0,
          warnings: [],
        },
        metrics: {} as any,
      },
      skillStateMap: new Map(),
      learnerProfile: profile,
      gates: [],
      config: DEFAULT_ANALYTICS_CONFIG,
    });

    expect(feedback.behaviorFeedback[0]?.reinforcerSuggestion).toBe("edible:cracker");
  });
});

describe("journey T3 GATE_BEHAVIOR_SAFE", () => {
  it("suppresses generalization when priority-1 inference present", () => {
    const unsafe: Inference[] = [
      {
        priority: 1,
        summary: "unsafe",
        rationale: [],
        suggestedActions: [],
        confirmed: false,
      },
    ];
    const feedback = generatePersonalizedFeedback({
      childId: 1,
      analysisResult: {
        childId: 1,
        insights: [],
        inferences: unsafe,
        skippedEvents: [],
        meta: {
          windowDays: 28,
          windowStart: NOW.toISOString(),
          windowEnd: NOW.toISOString(),
          totalEventsProcessed: 0,
          skippedEventCount: 0,
          warnings: [],
        },
        metrics: {} as any,
      },
      skillStateMap: new Map([
        [
          1,
          {
            targetId: 1,
            label: "request break",
            domain: "communication",
            phase: "generalization",
            promptDependencyLevel: "partial",
            masteryMet: true,
            maintainedSince: NOW,
            consecutiveAccurateSessions: 5,
            consecutivePartialSessions: 0,
            accuracyLast5Sessions: 0.9,
            lastSessionDate: NOW,
            generalizationTrialCount: 0,
            allKnownSettings: true,
            notes: [],
          },
        ],
      ]),
      learnerProfile: profile,
      gates: evaluateAllProgressionGates(new Map(), unsafe, profile),
      config: DEFAULT_ANALYTICS_CONFIG,
    });

    expect(
      feedback.nextStepRecommendations.every((s) => s.abaStrategy.type !== "generalization_probe"),
    ).toBe(true);
  });
});

describe("journey T8 functionHypothesis unknown", () => {
  it("returns unknown when no rule matches", () => {
    const result = deriveFunctionHypothesis(
      {
        patternId: "REGULATION_REQUESTS_FREQUENT",
        severity: "info",
        confidence: 0.8,
        title: "t",
        summary: "s",
        evidence: { windowDays: 28 },
      },
      profile,
      DEFAULT_ANALYTICS_CONFIG,
    );
    expect(result.hypothesis).toBe("unknown");
    expect(result.ruleId).toBeNull();
  });
});

describe("journey T5 escape hypothesis", () => {
  it("derives escape for known difficulty antecedent", () => {
    const result = deriveFunctionHypothesis(
      {
        patternId: "A_B_HIGH_CORRELATION",
        severity: "watch",
        confidence: 0.7,
        title: "t",
        summary: "s",
        evidence: { windowDays: 28, antecedents: ["math task"] },
      },
      profile,
      DEFAULT_ANALYTICS_CONFIG,
    );
    expect(result.hypothesis).toBe("escape");
    expect(result.confirmed).toBe(false);
  });
});

describe("journey T7 profile incomplete", () => {
  it("returns empty personalized sections when profile null", () => {
    const result = buildLearnerJourneyResult({
      childId: 1,
      behaviorEvents: [],
      tabletEvents: [],
      sessions: [],
      targets: [],
      learnerProfile: null,
      now: NOW,
    });

    expect(result.feedback.skillFeedback).toEqual([]);
    expect(result.feedback.nextStepRecommendations).toEqual([]);
    expect(result.analysis.meta.warnings).toContain("PROFILE_INCOMPLETE");
  });
});

describe("journey T11 tiered next steps", () => {
  it("selects one step per priority tier", () => {
    const selected = selectNextSteps([
      {
        stepId: "a",
        label: "a",
        rationale: "r",
        abaStrategy: { type: "preference_assessment", rationale: "x" },
        gatesPassed: [],
        gatesBlocking: [],
        priority: 2,
      },
      {
        stepId: "b",
        label: "b",
        rationale: "r",
        abaStrategy: { type: "preference_assessment", rationale: "x" },
        gatesPassed: [],
        gatesBlocking: [],
        priority: 2,
      },
      {
        stepId: "c",
        label: "c",
        rationale: "r",
        abaStrategy: { type: "preference_assessment", rationale: "x" },
        gatesPassed: [],
        gatesBlocking: [],
        priority: 3,
      },
    ]);
    expect(selected.length).toBe(2);
    expect(selected.some((s) => s.priority === 2)).toBe(true);
    expect(selected.some((s) => s.priority === 3)).toBe(true);
  });
});

describe("journey T10 maintainedSince", () => {
  it("keeps maintenance phase after gap with imperfect session", () => {
    const target: SkillTarget = {
      id: 1,
      childId: 1,
      domain: "communication",
      label: "request break",
      masteryCriteria: { consecutiveSessions: 2, accuracyThreshold: 0.8, promptLevel: "partial" },
      maintainedSince: new Date("2026-05-01T12:00:00Z"),
      createdAt: new Date("2026-04-01T12:00:00Z"),
      archivedAt: null,
    };
    const sessions: SkillSessionLog[] = [
      {
        id: 1,
        childId: 1,
        skillTargetId: 1,
        occurredAt: new Date("2026-05-15T12:00:00Z"),
        promptLevel: "full",
        responseCorrect: false,
        settingFamiliarity: "known",
        personFamiliarity: "known",
        reinforcerUsed: null,
        notes: null,
      },
    ];

    const map = computeSkillStateMap([target], sessions, NOW);
    expect(map.get(1)?.phase).toBe("maintenance");
  });
});
