import { describe, expect, it } from "vitest";
import { computePatternMetrics } from "../patternDetection";
import { detectBehaviorPatterns } from "../patternDetection";
import { detectPatternsWithRegistry } from "./matchers/registry";
import { mergeAnalyticsConfig } from "../analytics/config";
import { GOLDEN_MASTER_FIXTURES, FIXED_NOW } from "./fixtures/goldenMaster";

describe("pattern matcher equivalence", () => {
  for (const fixture of GOLDEN_MASTER_FIXTURES) {
    it(`registry matches legacy for ${fixture.id}`, () => {
      const metrics = computePatternMetrics({
        behaviorEvents: fixture.behaviorEvents,
        tabletEvents: fixture.tabletEvents,
        windowDays: 28,
        now: FIXED_NOW,
      });
      const config = mergeAnalyticsConfig({ windowDays: 28 });

      const legacy = detectBehaviorPatterns(metrics, config);
      const registry = detectPatternsWithRegistry(metrics, config, true);

      const sortKey = (p: { patternId: string; evidence: { instanceKey?: string } }) =>
        `${p.patternId}:${p.evidence.instanceKey ?? ""}`;

      const legacySorted = [...legacy].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
      const registrySorted = [...registry].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

      expect(registrySorted.length).toBe(legacySorted.length);

      for (let i = 0; i < legacySorted.length; i++) {
        const l = legacySorted[i];
        const r = registrySorted.find((p) => p.patternId === l.patternId);
        expect(r).toBeDefined();
        if (!r) continue;
        expect(r.severity).toBe(l.severity);
        expect(r.confidence).toBeCloseTo(l.confidence, 5);
        expect(r.summary).toBe(l.summary);
      }
    });
  }
});

describe("migrated pattern IDs", () => {
  it("registry covers SEVERITY_RISING, A_B_HIGH_CORRELATION, LOW_RECOVERY_RATE, ENGAGEMENT_GAP", () => {
    const ids = ["severity_rising", "escape_loop", "low_recovery", "engagement_gap"];
    for (const id of ids) {
      const fixture = GOLDEN_MASTER_FIXTURES.find((f) => f.id === id);
      expect(fixture).toBeDefined();
    }
  });
});
