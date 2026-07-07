import { describe, expect, it } from "vitest";
import { DEFAULT_ANALYTICS_CONFIG } from "./analytics/config";
import { computeRecoveryStats } from "./patternDetection";
import { deriveRecoveryConfidence } from "./recoveryConfidence";
import { behaviorEventInScope } from "./severityScope";
import type { BehaviorEvent, TabletEvent } from "../schema";

const NOW = new Date("2026-05-28T12:00:00.000Z");

function abc(
  partial: Partial<BehaviorEvent> & Pick<BehaviorEvent, "id" | "occurredAt">,
): BehaviorEvent {
  return {
    childId: 1,
    antecedent: partial.antecedent ?? "noise",
    behavior: partial.behavior ?? "cover ears",
    consequence: partial.consequence ?? "quiet space",
    severity: partial.severity ?? "high",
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

function tap(id: number, at: string): TabletEvent {
  const occurredAt = new Date(at);
  return {
    id,
    childId: 1,
    clientEventId: `tap-${id}`,
    eventType: "communication_tap",
    payload: {},
    occurredAt,
    receivedAt: occurredAt,
  };
}

describe("deriveRecoveryConfidence", () => {
  it("returns low when no communication channel exists", () => {
    const result = deriveRecoveryConfidence({
      totalIntensityEpisodes: 5,
      matchedCount: 0,
      unrecoveredCount: 5,
      medianRecoveryMs: null,
      communicationTapsInWindow: 0,
      nearMissCommunicationTaps: 0,
      windowDays: 28,
      config: DEFAULT_ANALYTICS_CONFIG,
    });
    expect(result.confidence).toBe("low");
    expect(result.ruleId).toBe("no_communication_channel");
  });

  it("returns low for near-miss exposure uncertainty", () => {
    const result = deriveRecoveryConfidence({
      totalIntensityEpisodes: 4,
      matchedCount: 0,
      unrecoveredCount: 4,
      medianRecoveryMs: null,
      communicationTapsInWindow: 0,
      nearMissCommunicationTaps: 2,
      windowDays: 28,
      config: DEFAULT_ANALYTICS_CONFIG,
    });
    expect(result.ruleId).toBe("near_miss_exposure_uncertainty");
  });

  it("returns high for multiple fast recoveries with comm present", () => {
    const result = deriveRecoveryConfidence({
      totalIntensityEpisodes: 4,
      matchedCount: 3,
      unrecoveredCount: 1,
      medianRecoveryMs: 20 * 60 * 1000,
      communicationTapsInWindow: 5,
      nearMissCommunicationTaps: 0,
      windowDays: 28,
      config: DEFAULT_ANALYTICS_CONFIG,
    });
    expect(result.confidence).toBe("high");
    expect(result.ruleId).toBe("fast_median_recovery");
  });
});

describe("severityScope intensity episodes", () => {
  it("includes medium episodes with intensity context tags", () => {
    const event = abc({
      id: 1,
      occurredAt: NOW,
      severity: "medium",
      contextTags: ["meltdown"],
    });
    expect(behaviorEventInScope(event, { kind: "intensity_episode" })).toBe(true);
  });

  it("excludes plain medium episodes without context elevation", () => {
    const event = abc({ id: 1, occurredAt: NOW, severity: "medium" });
    expect(behaviorEventInScope(event, { kind: "intensity_episode" })).toBe(false);
  });
});

describe("computeRecoveryStats integration", () => {
  it("assigns zero-match low confidence even when median is unavailable", () => {
    const events = [
      abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z") }),
      abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z") }),
    ];
    const stats = computeRecoveryStats(events, [], DEFAULT_ANALYTICS_CONFIG, {
      communicationTapsInWindow: 0,
      nearMissCommunicationTaps: 0,
      windowDays: 28,
    });
    expect(stats?.recoveryConfidence).toBe("low");
    expect(stats?.recoveryConfidenceRuleId).toBe("no_communication_channel");
  });

  it("uses medium confidence for a single matched recovery", () => {
    const events = [
      abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z") }),
      abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z") }),
    ];
    const tablets = [tap(1, "2026-05-27T10:30:00Z")];
    const stats = computeRecoveryStats(events, tablets, DEFAULT_ANALYTICS_CONFIG, {
      communicationTapsInWindow: 1,
      nearMissCommunicationTaps: 0,
      windowDays: 28,
    });
    expect(stats?.matchedCount).toBe(1);
    expect(stats?.recoveryConfidence).toBe("medium");
    expect(stats?.recoveryConfidenceRuleId).toBe("single_match_timing");
  });
});
