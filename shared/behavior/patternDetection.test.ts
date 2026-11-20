import { describe, expect, it } from "vitest";
import { mergeAnalyticsConfig } from "./analytics/config";
import {
  computePatternMetrics,
  computeRecoveryStats,
  detectBehaviorPatterns,
} from "./patternDetection";
import { computeWindowBounds, inHalfOpenInterval, partitionEventsByWindow } from "./windowing";
import { referenceDigestSeverityCounts } from "./engine/severityCounts";
import type { BehaviorEvent, TabletEvent } from "../schema";

const NOW = new Date("2026-05-28T12:00:00.000Z");
const config = mergeAnalyticsConfig({ windowDays: 28 });

function abc(partial: Partial<BehaviorEvent> & Pick<BehaviorEvent, "id" | "occurredAt">): BehaviorEvent {
  return {
    childId: 1,
    antecedent: partial.antecedent ?? "noise",
    behavior: partial.behavior ?? "cover ears",
    consequence: partial.consequence ?? "quiet space",
    severity: partial.severity ?? "medium",
    contextTags: partial.contextTags ?? [],
    notes: null,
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
    clientEventId: `client-${partial.id}`,
    payload: {},
    receivedAt: partial.occurredAt,
    ...partial,
  };
}

describe("computeWindowBounds", () => {
  it("uses half-open recent and prior trend buckets spanning 2× windowDays", () => {
    const { windowStartMs, nowMs, recentStartMs, priorStartMs } = computeWindowBounds(28, NOW);

    expect(windowStartMs).toBe(nowMs - 28 * 86400000);
    expect(recentStartMs).toBe(windowStartMs);
    expect(priorStartMs).toBe(nowMs - 56 * 86400000);

    const recentBoundary = recentStartMs;
    expect(inHalfOpenInterval(recentBoundary, recentStartMs, nowMs)).toBe(true);
    expect(inHalfOpenInterval(priorStartMs, priorStartMs, recentStartMs)).toBe(true);
    expect(inHalfOpenInterval(priorStartMs, recentStartMs, nowMs)).toBe(false);
  });
});

describe("partitionEventsByWindow", () => {
  it("includes events on window boundaries and skips invalid timestamps", () => {
    const { windowStartMs, nowMs } = computeWindowBounds(28, NOW);
    const onStart = abc({ id: 1, occurredAt: new Date(windowStartMs) });
    const onNow = abc({ id: 2, occurredAt: NOW });
    const before = abc({ id: 3, occurredAt: new Date(windowStartMs - 1) });
    const bad = abc({ id: 4, occurredAt: "not-a-date" as unknown as Date });

    const { inWindow, skipped } = partitionEventsByWindow(
      [onStart, onNow, before, bad],
      windowStartMs,
      nowMs,
      "abc",
    );

    expect(inWindow.map((e) => e.id)).toEqual([1, 2]);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]?.eventId).toBe(4);
  });
});

describe("computePatternMetrics digest counts", () => {
  it("severityCounts and tabletEventCountInWindow match reference digest loop", () => {
    const { windowStartMs, nowMs } = computeWindowBounds(28, NOW);
    const onStart = abc({ id: 1, occurredAt: new Date(windowStartMs), severity: "low" });
    const onNow = abc({ id: 2, occurredAt: NOW, severity: "high" });
    const medium = abc({
      id: 3,
      occurredAt: new Date(windowStartMs + 86400000),
      severity: "medium",
    });
    const before = abc({ id: 5, occurredAt: new Date(windowStartMs - 1), severity: "high" });
    const tap = tablet({ id: 10, eventType: "communication_tap", occurredAt: NOW });

    const events = [onStart, onNow, medium, before];
    const metrics = computePatternMetrics({
      behaviorEvents: events,
      tabletEvents: [tap],
      windowDays: 28,
      now: NOW,
      config,
    });

    const ref = referenceDigestSeverityCounts(events, windowStartMs, nowMs);
    expect(metrics.severityCounts).toEqual(ref);
    expect(metrics.tabletEventCountInWindow).toBe(1);
    expect(metrics.skippedEventCount).toBe(0);
  });
});

describe("computeRecoveryStats greedy matcher", () => {
  it("matches each intensity episode to the earliest eligible tap within the window", () => {
    const episodes = [
      abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high" }),
      abc({ id: 2, occurredAt: new Date("2026-05-27T11:00:00Z"), severity: "high" }),
    ];
    const taps = [
      tablet({ id: 10, eventType: "communication_tap", occurredAt: new Date("2026-05-27T10:30:00Z") }),
      tablet({ id: 11, eventType: "communication_tap", occurredAt: new Date("2026-05-27T11:30:00Z") }),
    ];

    const stats = computeRecoveryStats(episodes, taps, config, {
      communicationTapsInWindow: 2,
      nearMissCommunicationTaps: 0,
      windowDays: 28,
    });

    expect(stats?.matchedCount).toBe(2);
    expect(stats?.recoveryRate).toBe(1);
    expect(stats?.unrecoveredCount).toBe(0);
  });

  it("does not reuse the same tap for two episodes", () => {
    const episodes = [
      abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high" }),
      abc({ id: 2, occurredAt: new Date("2026-05-27T10:15:00Z"), severity: "high" }),
    ];
    const taps = [
      tablet({ id: 10, eventType: "communication_tap", occurredAt: new Date("2026-05-27T10:20:00Z") }),
    ];

    const stats = computeRecoveryStats(episodes, taps, config, {
      communicationTapsInWindow: 1,
      nearMissCommunicationTaps: 0,
      windowDays: 28,
    });

    expect(stats?.matchedCount).toBe(1);
    expect(stats?.unrecoveredCount).toBe(1);
  });

  it("counts medium + meltdown tag as intensity episode via behaviorEventInScope", () => {
    const episodes = [
      abc({
        id: 1,
        occurredAt: new Date("2026-05-27T10:00:00Z"),
        severity: "medium",
        contextTags: ["meltdown"],
      }),
    ];
    const stats = computeRecoveryStats(episodes, [], config, {
      communicationTapsInWindow: 0,
      nearMissCommunicationTaps: 0,
      windowDays: 28,
    });

    expect(stats?.totalHighEvents).toBe(1);
    expect(stats?.recoveryRate).toBe(0);
  });
});

describe("detectBehaviorPatterns escalating vs non-escalating", () => {
  it("offers conservative support after one tagged situation without inferring function", () => {
    const metrics = computePatternMetrics({
      behaviorEvents: [
        abc({
          id: 1,
          occurredAt: new Date("2026-05-27T10:00:00Z"),
          antecedent: "Asked to put a preferred item away",
          behavior: "Did not participate",
          consequence: "Caregiver paused",
          contextTags: ["transition"],
        }),
      ],
      tabletEvents: [],
      windowDays: 28,
      now: NOW,
    });

    const situation = detectBehaviorPatterns(metrics, config).find(
      (candidate) => candidate.patternId === "SINGLE_EVENT_SITUATIONAL_SUPPORT",
    );

    expect(situation).toBeDefined();
    expect(situation?.evidence).toMatchObject({
      count: 1,
      observationScope: "single_event",
      supportsFunctionInference: false,
    });
    expect(situation?.summary).toContain("not a recurring pattern");
  });

  it("does not infer a single-event situation from caregiver free text alone", () => {
    const metrics = computePatternMetrics({
      behaviorEvents: [
        abc({
          id: 1,
          occurredAt: new Date("2026-05-27T10:00:00Z"),
          antecedent: "transition to homework",
          behavior: "refused",
          contextTags: [],
        }),
      ],
      tabletEvents: [],
      windowDays: 28,
      now: NOW,
    });

    expect(
      detectBehaviorPatterns(metrics, config).some(
        (candidate) => candidate.patternId === "SINGLE_EVENT_SITUATIONAL_SUPPORT",
      ),
    ).toBe(false);
  });

  it("recognizes one relevant situation even when unrelated history exists", () => {
    const metrics = computePatternMetrics({
      behaviorEvents: [
        abc({
          id: 1,
          occurredAt: new Date("2026-05-27T10:00:00Z"),
          contextTags: ["transition"],
        }),
        abc({
          id: 2,
          occurredAt: new Date("2026-05-20T10:00:00Z"),
          antecedent: "loud room",
          behavior: "covered ears",
          contextTags: ["noise"],
        }),
      ],
      tabletEvents: [],
      windowDays: 28,
      now: NOW,
    });

    expect(
      detectBehaviorPatterns(metrics, config).some(
        (candidate) => candidate.patternId === "SINGLE_EVENT_SITUATIONAL_SUPPORT",
      ),
    ).toBe(true);
  });

  it("uses repeated-event detection instead of the single-event signal once data repeats", () => {
    const metrics = computePatternMetrics({
      behaviorEvents: [
        abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), contextTags: ["transition"] }),
        abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z"), contextTags: ["transition"] }),
      ],
      tabletEvents: [],
      windowDays: 28,
      now: NOW,
    });

    expect(
      detectBehaviorPatterns(metrics, config).some(
        (candidate) => candidate.patternId === "SINGLE_EVENT_SITUATIONAL_SUPPORT",
      ),
    ).toBe(false);
  });

  it("emits A_B_HIGH_CORRELATION for low high-severity fraction", () => {
    const metrics = computePatternMetrics({
      behaviorEvents: [
        abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), antecedent: "math", behavior: "leave" }),
        abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z"), antecedent: "math", behavior: "leave" }),
      ],
      tabletEvents: [],
      windowDays: 28,
      now: NOW,
    });

    const patterns = detectBehaviorPatterns(metrics, config);
    expect(patterns.some((p) => p.patternId === "A_B_HIGH_CORRELATION")).toBe(true);
    expect(patterns.some((p) => p.patternId === "A_B_HIGH_CORRELATION_ESCALATING")).toBe(false);
  });

  it("emits A_B_HIGH_CORRELATION_ESCALATING when count and high fraction meet thresholds", () => {
    const metrics = computePatternMetrics({
      behaviorEvents: [
        abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high", antecedent: "math", behavior: "leave" }),
        abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z"), severity: "high", antecedent: "math", behavior: "leave" }),
        abc({ id: 3, occurredAt: new Date("2026-05-25T10:00:00Z"), severity: "high", antecedent: "math", behavior: "leave" }),
      ],
      tabletEvents: [],
      windowDays: 28,
      now: NOW,
    });

    const patterns = detectBehaviorPatterns(metrics, config);
    expect(patterns.some((p) => p.patternId === "A_B_HIGH_CORRELATION_ESCALATING")).toBe(true);
  });

  it("uses a single title for INTERACTION_DATA_GAP regardless of near-miss", () => {
    const base = {
      abcEventCount: 5,
      tabletEngagement: {
        communicationTaps: 0,
        promptCompletions: 0,
        promptStarts: 0,
        regulationRequests: 0,
        avgCommunicationsPerDay: null,
      },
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
      recentAvgCommunicationsPerDay: null,
      priorAvgCommunicationsPerDay: null,
      recentAbcEventCount: 0,
      priorAbcEventCount: 0,
      nearMissCommunicationTaps: 0,
      skippedEvents: [],
    };

    const withoutNearMiss = detectBehaviorPatterns({ ...base, nearMissCommunicationTaps: 0 }, config);
    const withNearMiss = detectBehaviorPatterns({ ...base, nearMissCommunicationTaps: 3 }, config);

    const gapA = withoutNearMiss.find((p) => p.patternId === "INTERACTION_DATA_GAP");
    const gapB = withNearMiss.find((p) => p.patternId === "INTERACTION_DATA_GAP");

    expect(gapA?.title).toBe(gapB?.title);
    expect(gapA?.title).toContain("do not overlap");
    expect(gapA?.summary).not.toBe(gapB?.summary);
    expect(gapB?.evidence.nearMissLookback).toBe(true);
  });
});

describe("countAbcInHalfOpen via computePatternMetrics", () => {
  it("includes medium+meltdown in recovery but uses high_severity_only for trend high counts", () => {
    const { priorStartMs, recentStartMs, nowMs } = computeWindowBounds(28, NOW);
    const priorEvent = abc({
      id: 1,
      occurredAt: new Date(priorStartMs + 86400000),
      severity: "medium",
      contextTags: ["meltdown"],
    });
    const recentHigh = abc({
      id: 2,
      occurredAt: new Date(recentStartMs + 86400000),
      severity: "high",
    });
    const recentMediumOnly = abc({
      id: 3,
      occurredAt: new Date(recentStartMs + 2 * 86400000),
      severity: "medium",
    });

    const metrics = computePatternMetrics({
      behaviorEvents: [priorEvent, recentHigh, recentMediumOnly],
      tabletEvents: [],
      windowDays: 28,
      now: NOW,
    });

    expect(metrics.recentTotal).toBeGreaterThan(0);
    expect(metrics.recentHigh).toBe(1);
    expect(metrics.priorHigh).toBe(0);
  });
});
