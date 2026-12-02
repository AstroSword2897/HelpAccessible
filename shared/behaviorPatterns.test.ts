import { describe, expect, it } from "vitest";
import { computeBehaviorPatterns } from "./behaviorPatterns";
import { evaluateInterventionRecommendations } from "./behavior/interventionRules";
import { computePatternMetrics, detectBehaviorPatterns } from "./behavior/patternDetection";
import { computeBehaviorRecommendations } from "./behavior/recommendations";
import type { BehaviorEvent, TabletEvent } from "./schema";

const NOW = new Date("2026-05-28T12:00:00.000Z");

function abc(partial: Partial<BehaviorEvent> & Pick<BehaviorEvent, "id" | "occurredAt">): BehaviorEvent {
  return {
    childId: 1,
    antecedent: partial.antecedent ?? "noise in hallway",
    behavior: partial.behavior ?? "covering ears",
    consequence: partial.consequence ?? "quiet space offered",
    severity: partial.severity ?? "medium",
    contextTags: partial.contextTags ?? [],
    notes: partial.notes ?? null,
    durationMs: null,
    endedAt: null,
    settingFamiliarity: "known",
    personFamiliarity: "known",
    analysisPeriod: "intervention",
    createdAt: partial.occurredAt,
    ...partial,
  };
}

function priorPeriodAbc(partial: Partial<BehaviorEvent> & Pick<BehaviorEvent, "id">): BehaviorEvent {
  return abc({
    occurredAt: new Date(`2026-04-${String(10 + (partial.id % 10)).padStart(2, "0")}T10:00:00Z`),
    severity: "medium",
    ...partial,
  });
}

function tablet(partial: Partial<TabletEvent> & Pick<TabletEvent, "id" | "eventType" | "occurredAt">): TabletEvent {
  return {
    childId: 1,
    clientEventId: partial.clientEventId ?? `client-${partial.id}`,
    payload: partial.payload ?? {},
    receivedAt: partial.occurredAt,
    ...partial,
  };
}

describe("behavior pattern taxonomy", () => {
  it("reports baseline observations separately without turning them into active patterns", () => {
    const baselineEvents = [
      abc({
        id: 91,
        occurredAt: new Date("2026-05-27T10:00:00Z"),
        severity: "high",
        analysisPeriod: "baseline",
      }),
      abc({
        id: 92,
        occurredAt: new Date("2026-05-26T10:00:00Z"),
        severity: "high",
        analysisPeriod: "baseline",
      }),
    ];

    const summary = computeBehaviorPatterns({
      childId: 1,
      behaviorEvents: baselineEvents,
      tabletEvents: [],
      now: NOW,
    });

    expect(summary.abcEventCount).toBe(0);
    expect(summary.detectedPatterns).toEqual([]);
    // Owner review of #278 (2026-11-21): no intervention-period entries is a warning, not abstention. Baseline
    // entries still never count, so nothing is detected from them.
    expect(summary.measurementQuality).toMatchObject({
      status: "sufficient",
      baselineObservationCount: 2,
      interventionObservationCount: 0,
      abstentionReasons: [],
    });
  });

  it("emits stable pattern IDs instead of ad-hoc insight strings", () => {
    const behaviorEvents: BehaviorEvent[] = [
      abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high", antecedent: "math", behavior: "leave" }),
      abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z"), severity: "high", antecedent: "math", behavior: "leave" }),
      abc({ id: 3, occurredAt: new Date("2026-05-25T10:00:00Z"), severity: "high", antecedent: "math", behavior: "leave" }),
      abc({ id: 4, occurredAt: new Date("2026-05-12T10:00:00Z"), severity: "high" }),
      abc({ id: 5, occurredAt: new Date("2026-05-11T10:00:00Z"), severity: "medium" }),
      priorPeriodAbc({ id: 6, severity: "medium" }),
      priorPeriodAbc({ id: 7, severity: "medium" }),
      priorPeriodAbc({ id: 8, severity: "medium" }),
      priorPeriodAbc({ id: 9, severity: "high" }),
    ];

    const summary = computeBehaviorPatterns({
      childId: 1,
      behaviorEvents,
      tabletEvents: [],
      now: NOW,
    });

    expect(summary.detectedPatterns.some((p) => p.patternId === "A_B_HIGH_CORRELATION_ESCALATING")).toBe(true);
    expect(summary.detectedPatterns.some((p) => p.patternId === "SEVERITY_RISING")).toBe(true);
    expect(summary.insights.every((i) => i.id === i.patternId)).toBe(true);
    expect(summary.insights.some((i) => i.id === "severity-rising")).toBe(false);
  });

  it("detects LOW_RECOVERY_RATE and HIGH_PROMPT_DEPENDENCY with stable IDs", () => {
    const metrics = computePatternMetrics({
      // M2: one logged hard moment is below LOW_RECOVERY_RATE's sample threshold (2), so log two.
      behaviorEvents: [
        abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high" }),
        abc({ id: 2, occurredAt: new Date("2026-05-20T10:00:00Z"), severity: "high" }),
      ],
      tabletEvents: [
        tablet({ id: 10, eventType: "communication_tap", occurredAt: new Date("2026-05-27T11:30:00Z") }),
        tablet({ id: 11, eventType: "prompt_started", occurredAt: new Date("2026-05-26T10:00:00Z"), payload: { promptIndex: 0, lessonPromptCount: 1 } }),
        tablet({ id: 12, eventType: "prompt_started", occurredAt: new Date("2026-05-25T10:00:00Z"), payload: { promptIndex: 0, lessonPromptCount: 1 } }),
        tablet({ id: 13, eventType: "prompt_started", occurredAt: new Date("2026-05-24T10:00:00Z"), payload: { promptIndex: 0, lessonPromptCount: 1 } }),
        tablet({ id: 14, eventType: "prompt_completed", occurredAt: new Date("2026-05-23T10:00:00Z") }),
      ],
      windowDays: 28,
      now: NOW,
    });

    const patterns = detectBehaviorPatterns(metrics);
    expect(patterns.some((p) => p.patternId === "LOW_RECOVERY_RATE")).toBe(true);
    expect(patterns.some((p) => p.patternId === "HIGH_PROMPT_DEPENDENCY")).toBe(true);
  });
});

describe("intervention rule engine", () => {
  it("maps SEVERITY_RISING to ranked deterministic interventions with trace", () => {
    const summary = computeBehaviorPatterns({
      childId: 1,
      behaviorEvents: [
        abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high" }),
        abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z"), severity: "high" }),
        abc({ id: 3, occurredAt: new Date("2026-05-25T10:00:00Z"), severity: "high" }),
        abc({ id: 4, occurredAt: new Date("2026-05-12T10:00:00Z"), severity: "high" }),
        abc({ id: 5, occurredAt: new Date("2026-05-11T10:00:00Z"), severity: "medium" }),
        priorPeriodAbc({ id: 6, severity: "medium" }),
        priorPeriodAbc({ id: 7, severity: "medium" }),
        priorPeriodAbc({ id: 8, severity: "medium" }),
        priorPeriodAbc({ id: 9, severity: "high" }),
      ],
      tabletEvents: [],
      now: NOW,
    });

    const { recommendations, trace } = evaluateInterventionRecommendations({
      patterns: summary.detectedPatterns,
    });

    expect(recommendations.length).toBeGreaterThan(0);
    expect(recommendations[0].rank).toBe(1);
    expect(recommendations.some((r) => r.interventionId === "ENABLE_REGULATION_MODE")).toBe(true);
    expect(trace.some((t) => t.patternId === "SEVERITY_RISING")).toBe(true);
    expect(recommendations[0].trace.length).toBeGreaterThan(0);
  });

  it("suppresses interventions on cooldown", () => {
    const summary = computeBehaviorPatterns({
      childId: 1,
      behaviorEvents: [
        abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high" }),
        abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z"), severity: "high" }),
        abc({ id: 3, occurredAt: new Date("2026-05-25T10:00:00Z"), severity: "high" }),
        abc({ id: 4, occurredAt: new Date("2026-05-12T10:00:00Z"), severity: "high" }),
        abc({ id: 5, occurredAt: new Date("2026-05-11T10:00:00Z"), severity: "medium" }),
        priorPeriodAbc({ id: 6, severity: "medium" }),
        priorPeriodAbc({ id: 7, severity: "medium" }),
        priorPeriodAbc({ id: 8, severity: "medium" }),
        priorPeriodAbc({ id: 9, severity: "high" }),
      ],
      tabletEvents: [],
      now: NOW,
    });

    const { recommendations, suppressed } = evaluateInterventionRecommendations({
      patterns: summary.detectedPatterns,
      context: {
        now: NOW,
        lastCompletedAtByIntervention: {
          ENABLE_REGULATION_MODE: new Date("2026-05-28T10:00:00Z").toISOString(),
        },
      },
    });

    expect(suppressed.some((s) => s.interventionId === "ENABLE_REGULATION_MODE" && s.reason === "cooldown")).toBe(
      true,
    );
    expect(recommendations.some((r) => r.interventionId === "ENABLE_REGULATION_MODE")).toBe(false);
  });
});

describe("computeBehaviorRecommendations integration", () => {
  it("returns full recommendation payload", () => {
    const result = computeBehaviorRecommendations({
      childId: 1,
      behaviorEvents: [
        abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high" }),
        abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z"), severity: "high" }),
        abc({ id: 3, occurredAt: new Date("2026-05-25T10:00:00Z"), severity: "high" }),
      ],
      tabletEvents: [],
      now: NOW,
    });

    expect(result.patterns.length).toBeGreaterThan(0);
    expect(result.recommendations.length).toBeGreaterThan(0);
    expect(result.trace.length).toBeGreaterThan(0);
  });
});
