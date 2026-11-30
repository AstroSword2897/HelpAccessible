import { describe, expect, it } from "vitest";
import { DEFAULT_ANALYTICS_CONFIG } from "./analytics/config";
import { analyzeChild } from "./analytics";
import {
  computePromptLevelDistribution,
  generateInferences,
  enableInferenceRulesPhase4b,
  INFERENCE_RULES,
} from "./inferenceEngine";
import { computePatternMetrics, detectBehaviorPatterns } from "./patternDetection";
import type { BehaviorEvent, TabletEvent } from "../schema";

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

function tablet(partial: Partial<TabletEvent> & Pick<TabletEvent, "id" | "eventType" | "occurredAt">): TabletEvent {
  return {
    childId: 1,
    clientEventId: partial.clientEventId ?? `client-${partial.id}`,
    payload: partial.payload ?? {},
    receivedAt: partial.occurredAt,
    ...partial,
  };
}

describe("analyzeChild survivorship bias", () => {
  it("reports recoveryRate with unrecoveredCount when most episodes lack taps", () => {
    const behaviorEvents: BehaviorEvent[] = [];
    for (let i = 0; i < 20; i += 1) {
      behaviorEvents.push(
        abc({
          id: i + 1,
          occurredAt: new Date(`2026-05-${String(27 - (i % 10)).padStart(2, "0")}T10:00:00Z`),
          severity: "high",
        }),
      );
    }

    const result = analyzeChild({
      childId: 1,
      behaviorEvents,
      tabletEvents: [
        tablet({
          id: 100,
          eventType: "communication_tap",
          occurredAt: new Date("2026-05-27T11:00:00Z"),
        }),
      ],
      now: NOW,
    });

    const recovery = result.insights.find((p) => p.patternId === "LOW_RECOVERY_RATE");
    expect(recovery).toBeDefined();
    expect(recovery!.evidence.recoveryRate).toBeCloseTo(0.05, 1);
    expect(recovery!.evidence.unrecoveredCount).toBe(19);
    expect(recovery!.evidence.medianRecoveryMs).toBeDefined();
  });
});

describe("windowDays-respecting trend", () => {
  it("places events in recent vs prior buckets using windowDays", () => {
    const windowDays = 14;
    const behaviorEvents: BehaviorEvent[] = [
      abc({
        id: 1,
        occurredAt: new Date("2026-05-20T10:00:00Z"),
        severity: "high",
      }),
      abc({
        id: 2,
        occurredAt: new Date("2026-05-10T10:00:00Z"),
        severity: "high",
      }),
      abc({
        id: 3,
        occurredAt: new Date("2026-05-09T10:00:00Z"),
        severity: "medium",
      }),
    ];

    const metrics = computePatternMetrics({
      behaviorEvents,
      tabletEvents: [],
      windowDays,
      now: NOW,
    });

    expect(metrics.recentHigh).toBe(1);
    expect(metrics.priorHigh).toBe(1);
  });
});

describe("inference R1", () => {
  it("fires priority-1 inference when recovery low and severity rising", () => {
    const behaviorEvents: BehaviorEvent[] = [
      abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high" }),
      abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z"), severity: "high" }),
      abc({ id: 3, occurredAt: new Date("2026-05-25T10:00:00Z"), severity: "high" }),
      abc({ id: 4, occurredAt: new Date("2026-05-12T10:00:00Z"), severity: "high" }),
      abc({ id: 5, occurredAt: new Date("2026-05-11T10:00:00Z"), severity: "medium" }),
      abc({ id: 6, occurredAt: new Date("2026-04-15T10:00:00Z"), severity: "medium" }),
      abc({ id: 7, occurredAt: new Date("2026-04-16T10:00:00Z"), severity: "medium" }),
      abc({ id: 8, occurredAt: new Date("2026-04-17T10:00:00Z"), severity: "medium" }),
      abc({ id: 9, occurredAt: new Date("2026-04-18T10:00:00Z"), severity: "high" }),
    ];

    // M4: R1 needs a Talk channel in the window; this one tap follows no logged hard moment within 24 h.
    const analysis = analyzeChild({
      childId: 1,
      behaviorEvents,
      tabletEvents: [tablet({ id: 1, eventType: "communication_tap", occurredAt: new Date("2026-05-20T10:00:00Z") })],
      now: NOW,
      windowDays: 28,
    });

    const inferences = generateInferences({
      insights: analysis.insights,
      metrics: analysis.metrics,
      config: DEFAULT_ANALYTICS_CONFIG,
      learnerProfile: null,
      skillState: new Map(),
    });

    expect(inferences.some((i) => i.ruleId === "R1" && i.priority === 1)).toBe(true);
  });
});

describe("inference R2", () => {
  // M11: R2 reads every qualifying trigger loop; the A→B patterns are capped at two, so it could never fire from them.
  it("fires when ≥3 distinct antecedents each recur in trigger loops", () => {
    const r2 = INFERENCE_RULES.find((r) => r.id === "R2")!;
    const ctx = {
      insights: [
        {
          patternId: "A_B_HIGH_CORRELATION" as const,
          severity: "watch" as const,
          confidence: 0.7,
          title: "loop",
          summary: "loop",
          evidence: { windowDays: 28, antecedents: ["noise", "demand"] },
        },
        {
          patternId: "A_B_HIGH_CORRELATION_ESCALATING" as const,
          severity: "action" as const,
          confidence: 0.8,
          title: "loop2",
          summary: "loop2",
          evidence: { windowDays: 28, antecedents: ["transition"] },
        },
      ],
      metrics: { triggerLoops: ["noise", "demand", "transition"].map((a) => ({ antecedent: a, behavior: "b", count: 2, highCount: 0, antecedentNorm: a })) } as unknown as ReturnType<typeof computePatternMetrics>,
      config: DEFAULT_ANALYTICS_CONFIG,
      learnerProfile: null,
      skillState: new Map(),
    };

    expect(r2.when(ctx)).toBe(true);
    const built = r2.build(ctx);
    expect(built.ruleId).toBe("R2");
    expect(built.priority).toBe(2);
    expect(built.summary).toMatch(/antecedent review/i);
    expect(built.rationale.join(" ")).not.toMatch(/same behavior/i);
    expect(built.rationale.join(" ")).toMatch(/antecedent-and-behavior pattern/i);
  });

  it("does not fire with fewer than 3 antecedents", () => {
    const r2 = INFERENCE_RULES.find((r) => r.id === "R2")!;
    expect(
      r2.when({
        insights: [
          {
            patternId: "A_B_HIGH_CORRELATION",
            severity: "watch",
            confidence: 0.7,
            title: "loop",
            summary: "loop",
            evidence: { windowDays: 28, antecedents: ["noise", "demand"] },
          },
        ],
        metrics: { triggerLoops: ["noise", "demand"].map((a) => ({ antecedent: a, behavior: "b", count: 2, highCount: 0, antecedentNorm: a })) } as unknown as ReturnType<typeof computePatternMetrics>,
        config: DEFAULT_ANALYTICS_CONFIG,
        learnerProfile: null,
        skillState: new Map(),
      }),
    ).toBe(false);
  });
});

describe("inference R3", () => {
  it("is disabled so missing tablet overlap is not inferred as a communication gap", () => {
    const r3 = INFERENCE_RULES.find((r) => r.id === "R3")!;
    expect(r3.enabled).toBe(false);
  });

  it("does not fire when nearMissLookback is true", () => {
    const r3 = INFERENCE_RULES.find((r) => r.id === "R3")!;
    expect(
      r3.when({
        insights: [
          {
            patternId: "ENGAGEMENT_GAP",
            severity: "watch",
            confidence: 0.375,
            title: "gap",
            summary: "gap",
            evidence: { windowDays: 28, nearMissLookback: true },
          },
        ],
        metrics: {} as ReturnType<typeof computePatternMetrics>,
        config: DEFAULT_ANALYTICS_CONFIG,
        learnerProfile: null,
        skillState: new Map(),
      }),
    ).toBe(false);
  });

  it("tags prompt dependency when distribution is all full prompts", () => {
    const r3 = INFERENCE_RULES.find((r) => r.id === "R3")!;
    const built = r3.build({
      insights: [
        {
          patternId: "ENGAGEMENT_GAP",
          severity: "watch",
          confidence: 0.75,
          title: "gap",
          summary: "gap",
          evidence: { windowDays: 28, nearMissLookback: false },
        },
      ],
      metrics: {} as ReturnType<typeof computePatternMetrics>,
      config: DEFAULT_ANALYTICS_CONFIG,
      learnerProfile: null,
      skillState: new Map(),
      promptLevelDistribution: {
        full: 3,
        partial: 0,
        gesture: 0,
        independent: 0,
        unknown: 0,
      },
    });
    expect(built.tags).toContain("PROMPT_DEPENDENCY_STALLED");
  });

  it("does not treat a missing prompt level as independent performance", () => {
    const dist = computePromptLevelDistribution(
      [
        {
          eventType: "communication_tap",
          payload: {},
          occurredAt: NOW,
        },
      ],
      NOW.getTime() - 1_000,
      NOW.getTime(),
    );

    expect(dist).toEqual({
      full: 0,
      partial: 0,
      gesture: 0,
      independent: 0,
      unknown: 1,
    });
  });
});

describe("inference R4", () => {
  it("fires when ≥2 HIGH_CONTEXT_TAG_LOAD insights are present", () => {
    const r4 = INFERENCE_RULES.find((r) => r.id === "R4")!;
    const ctx = {
      insights: [
        {
          patternId: "HIGH_CONTEXT_TAG_LOAD" as const,
          severity: "watch" as const,
          confidence: 0.6,
          title: "tag",
          summary: "tag",
          evidence: { windowDays: 28, sampleLabels: ["noise"] },
        },
        {
          patternId: "HIGH_CONTEXT_TAG_LOAD" as const,
          severity: "watch" as const,
          confidence: 0.6,
          title: "tag2",
          summary: "tag2",
          evidence: { windowDays: 28, sampleLabels: ["crowd"] },
        },
      ],
      metrics: {} as ReturnType<typeof computePatternMetrics>,
      config: DEFAULT_ANALYTICS_CONFIG,
      learnerProfile: null,
      skillState: new Map(),
    };
    expect(r4.when(ctx)).toBe(true);
    const built = r4.build(ctx);
    expect(built.ruleId).toBe("R4");
    expect(built.suggestedActions.some((a) => a.includes("noise"))).toBe(true);
    expect(built.suggestedActions.some((a) => a.includes("crowd"))).toBe(true);
  });

  it("does not fire with a single HIGH_CONTEXT_TAG_LOAD insight", () => {
    const r4 = INFERENCE_RULES.find((r) => r.id === "R4")!;
    expect(
      r4.when({
        insights: [
          {
            patternId: "HIGH_CONTEXT_TAG_LOAD",
            severity: "watch",
            confidence: 0.6,
            title: "tag",
            summary: "tag",
            evidence: { windowDays: 28, sampleLabels: ["noise"] },
          },
        ],
        metrics: {} as ReturnType<typeof computePatternMetrics>,
        config: DEFAULT_ANALYTICS_CONFIG,
        learnerProfile: null,
        skillState: new Map(),
      }),
    ).toBe(false);
  });
});

describe("R5 exposure guard", () => {
  it("does not fire when ABC volume also dropped", () => {
    const rules = enableInferenceRulesPhase4b(INFERENCE_RULES);
    const r5 = rules.find((r) => r.id === "R5")!;

    const ctx = {
      insights: [],
      metrics: {
        recentAvgCommunicationsPerDay: 0.6,
        priorAvgCommunicationsPerDay: 1.2,
        recentAbcEventCount: 2,
        priorAbcEventCount: 10,
        windowDays: 28,
      } as ReturnType<typeof computePatternMetrics>,
      config: DEFAULT_ANALYTICS_CONFIG,
      learnerProfile: null,
      skillState: new Map(),
    };

    expect(r5.when(ctx)).toBe(false);
  });
});

describe("skipped invalid timestamps", () => {
  it("quarantines bad timestamps", () => {
    const result = analyzeChild({
      childId: 1,
      behaviorEvents: [
        abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z") }),
        { ...abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z") }), occurredAt: "invalid" as any },
      ],
      tabletEvents: [],
      now: NOW,
    });

    expect(result.skippedEvents.length).toBe(1);
    expect(result.meta.skippedEventCount).toBe(1);
  });
});
