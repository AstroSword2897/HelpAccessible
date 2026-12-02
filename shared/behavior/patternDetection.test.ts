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

/** docs/behavior/PROMPT_DEPENDENCY_MEASUREMENT.md: lessons are the unit, not prompts. */
describe("HIGH_PROMPT_DEPENDENCY counts lessons, not prompts", () => {
  let nextId = 1000;
  const day = (d: number, h = 9) => new Date(Date.UTC(2026, 4, d, h));
  /** One lesson of `prompts` prompts, started at `start`; `completed` adds the lesson's prompt_completed. */
  function lesson(d: number, prompts: number, completed: boolean, upTo = prompts): TabletEvent[] {
    const events: TabletEvent[] = [];
    for (let i = 0; i < upTo; i++) {
      events.push(tablet({ id: nextId++, eventType: "prompt_started", occurredAt: day(d, 9 + i), payload: { promptIndex: i, lessonPromptCount: prompts } }));
    }
    if (completed) events.push(tablet({ id: nextId++, eventType: "prompt_completed", occurredAt: day(d, 9 + prompts), payload: { count: prompts } }));
    return events;
  }
  const detect = (tabletEvents: TabletEvent[]) => {
    const metrics = computePatternMetrics({ behaviorEvents: [], tabletEvents, windowDays: 28, now: NOW });
    return { metrics, hit: detectBehaviorPatterns(metrics, config).find((p) => p.patternId === "HIGH_PROMPT_DEPENDENCY") };
  };

  it("three-prompt lessons that are all finished do not fire (they used to: 3 starts vs 1 completion each)", () => {
    const { metrics, hit } = detect([...lesson(20, 3, true), ...lesson(21, 3, true), ...lesson(22, 3, true)]);
    expect(metrics.tabletEngagement.promptStarts).toBe(9);
    expect(metrics.tabletEngagement.lessonStarts).toBe(3);
    expect(hit).toBeUndefined();
  });

  it("lessons started and abandoned fire, counted by lesson starts", () => {
    const { hit } = detect([...lesson(20, 3, false, 1), ...lesson(21, 3, false, 1), ...lesson(22, 3, false, 1), ...lesson(23, 3, true)]);
    expect(hit).toBeDefined();
    expect(hit!.evidence.count).toBe(4);
    expect(hit!.summary).toMatch(/4 lesson starts vs 1 lesson completions/);
  });

  it("a lesson interrupted after its second prompt is one start with no completion", () => {
    const { metrics } = detect(lesson(20, 3, false, 2));
    expect(metrics.tabletEngagement.lessonStarts).toBe(1);
    expect(metrics.tabletEngagement.promptCompletions).toBe(0);
  });

  it("abstains while the window holds prompt starts recorded before promptIndex existed", () => {
    const legacy = [20, 21, 22, 23].map((d) => tablet({ id: nextId++, eventType: "prompt_started", occurredAt: day(d) }));
    const { metrics, hit } = detect(legacy);
    expect(metrics.tabletEngagement.unclassifiedPromptStarts).toBe(4);
    expect(hit).toBeUndefined();
  });
});
