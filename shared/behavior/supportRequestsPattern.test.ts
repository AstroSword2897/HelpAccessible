/**
 * V1-18 (docs/backlog/V1-18-support-requests-pattern.md): what the child asks for on the tablet (Help, Break, More time,
 * Stop) is counted and becomes a pattern with an idea, without any logged hard moment. Each test names the count or
 * rule that decided and what came back.
 */
import { describe, expect, it } from "vitest";
import { runBehaviorPipeline } from "./engine/pipeline";
import { computePatternMetrics } from "./patternDetection";
import { mergeAnalyticsConfig, SUPPORT_REQUESTS_MIN_COUNT } from "./analytics/config";
import { PATTERN_PLAIN_NAMES, PATTERN_TAXONOMY_META, patternPlainName } from "./patternTaxonomy";
import { tablet, FIXED_NOW } from "./engine/fixtures/goldenMaster";
import type { TabletEvent, TabletEventType } from "../schema";

const NOW = FIXED_NOW;
const HOUR = 60 * 60 * 1000;
const ago = (h: number) => new Date(NOW.getTime() - h * HOUR);
const config = mergeAnalyticsConfig({});
const SUPPORT_TYPES = ["help_requested", "break_requested", "more_time_requested", "stop_requested"] as const;

const events = (types: readonly TabletEventType[], hoursAgo = (i: number) => 5 + i * 30): TabletEvent[] =>
  types.map((eventType, i) => tablet({ id: i + 1, occurredAt: ago(hoursAgo(i)), eventType, payload: { source: "talk" } }));
const supportCount = (te: TabletEvent[]) =>
  computePatternMetrics({ behaviorEvents: [], tabletEvents: te, windowDays: 28, now: NOW, config }).tabletEngagement.supportRequests;
const run = (te: TabletEvent[], usePatternRegistry: boolean) =>
  runBehaviorPipeline({ childId: 1, behaviorEvents: [], tabletEvents: te, now: NOW, usePatternRegistry, applyOutcomeFeedback: usePatternRegistry });

describe("V1-18 counting support requests", () => {
  it("the minimum is 3 requests", () => {
    expect(SUPPORT_REQUESTS_MIN_COUNT).toBe(3);
    expect(config.supportRequestsMinCount).toBe(3);
  });

  for (const type of SUPPORT_TYPES) {
    it(`counts ${type}`, () => {
      expect(supportCount(events([type]))).toBe(1);
    });
  }

  it("does not count calm-break openings, Talk taps, distress, or Learn's simpler and different requests", () => {
    const others = ["regulation_enter_requested", "regulation_exit_requested", "communication_tap", "distress_reported", "simpler_activity_requested", "different_activity_requested", "repeat_requested"] as const;
    expect(supportCount(events(others))).toBe(0);
  });

  it("does not count requests outside the 28-day window", () => {
    expect(supportCount(events(["help_requested", "help_requested"], (i) => 24 * (29 + i)))).toBe(0);
  });
});

describe("V1-18 SUPPORT_REQUESTS_FREQUENT, production path (registry) and legacy path", () => {
  for (const usePatternRegistry of [true, false]) {
    const path = usePatternRegistry ? "production" : "legacy";

    it(`${path}: 3 requests and no ABC log give the pattern and the practise-phrases idea, triggered by it`, () => {
      const r = run(events(["help_requested", "break_requested", "more_time_requested"]), usePatternRegistry);
      const p = r.patterns.find((x) => x.patternId === "SUPPORT_REQUESTS_FREQUENT");
      expect(p).toMatchObject({ severity: "info", evidence: { count: 3, threshold: 3, windowDays: 28 } });
      expect(p!.confidence).toBeGreaterThan(0);
      const rec = r.recommendations.find((x) => x.interventionId === "PRACTICE_COMMUNICATION_PHRASES");
      expect(rec?.triggeredByPatterns).toContain("SUPPORT_REQUESTS_FREQUENT");
      expect(rec?.trace.map((t) => t.ruleId)).toContain("SUPPORT_REQUESTS_FREQUENT→PRACTICE_COMMUNICATION_PHRASES");
    });

    it(`${path}: 2 requests are below the minimum, so no pattern and no idea from it`, () => {
      const r = run(events(["help_requested", "stop_requested"]), usePatternRegistry);
      expect(r.patterns.map((x) => x.patternId)).not.toContain("SUPPORT_REQUESTS_FREQUENT");
      expect(r.recommendations.some((x) => x.triggeredByPatterns.includes("SUPPORT_REQUESTS_FREQUENT"))).toBe(false);
    });
  }
});

describe("V1-18 wording counts requests and never says why", () => {
  it("summary, title and caregiver name", () => {
    const p = run(events(["help_requested", "help_requested", "stop_requested", "break_requested"]), true).patterns.find(
      (x) => x.patternId === "SUPPORT_REQUESTS_FREQUENT",
    );
    expect(p?.summary).toBe("Asked for help, a break, more time or stop 4 times on the tablet.");
    expect(p?.title).toBe("Help, a break, more time or stop asked for often");
    expect(PATTERN_TAXONOMY_META.SUPPORT_REQUESTS_FREQUENT).toEqual({ category: "engagement", label: "Help, a break, more time or stop asked for often" });
    expect(patternPlainName("SUPPORT_REQUESTS_FREQUENT")).toBe(
      "your child asked for help, a break, more time or to stop on the tablet several times",
    );
    for (const text of [p!.summary, PATTERN_PLAIN_NAMES.SUPPORT_REQUESTS_FREQUENT]) {
      expect(text).not.toMatch(/because|escape|avoid|function|SUPPORT_REQUESTS/i);
    }
  });
});
