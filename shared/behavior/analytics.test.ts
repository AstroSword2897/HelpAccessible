import { describe, expect, it } from "vitest";
import { DEFAULT_ANALYTICS_CONFIG } from "./analytics/config";
import { analyzeChild } from "./analytics";
import { generateInferences, enableInferenceRulesPhase4b, INFERENCE_RULES } from "./inferenceEngine";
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

    const analysis = analyzeChild({
      childId: 1,
      behaviorEvents,
      tabletEvents: [],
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
