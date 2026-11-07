/**
 * Measurement fixes (docs/behavior/BLM_MEASUREMENT_FIXES.md): M2, M3. Each test failed before its fix
 * (the C0 audit reproductions, inverted) and names which rule refused and what came back.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { runBehaviorPipeline } from "./pipeline";
import { computePatternMetrics, detectBehaviorPatterns } from "../patternDetection";
import { mergeAnalyticsConfig } from "../analytics/config";
import { abc, tablet, FIXED_NOW } from "./fixtures/goldenMaster";
import type { BehaviorEvent, TabletEvent } from "../../schema";

const NOW = FIXED_NOW;
const HOUR = 60 * 60 * 1000;
const ago = (h: number) => new Date(NOW.getTime() - h * HOUR);
const config = mergeAnalyticsConfig({});

const prod = (be: BehaviorEvent[], te: TabletEvent[]) =>
  runBehaviorPipeline({ childId: 1, behaviorEvents: be, tabletEvents: te, now: NOW, usePatternRegistry: true, applyOutcomeFeedback: true });
const legacy = (be: BehaviorEvent[], te: TabletEvent[]) =>
  runBehaviorPipeline({ childId: 1, behaviorEvents: be, tabletEvents: te, now: NOW, usePatternRegistry: false, applyOutcomeFeedback: false });
const ids = (r: ReturnType<typeof runBehaviorPipeline>) => r.patterns.map((p) => p.patternId);
const metrics = (be: BehaviorEvent[], te: TabletEvent[]) => computePatternMetrics({ behaviorEvents: be, tabletEvents: te, windowDays: 28, now: NOW, config });

describe("M2 sample sufficiency: a below-sample pattern is held back and flagged", () => {
  it("one intensity episode: no LOW_RECOVERY_RATE, no suggestion from it, INSUFFICIENT_SAMPLE warning", () => {
    const r = prod([abc({ id: 1, occurredAt: ago(30), severity: "high" })], [tablet({ id: 1, occurredAt: ago(29), eventType: "communication_tap" })]);
    expect(ids(r)).not.toContain("LOW_RECOVERY_RATE");
    expect(r.recommendations.some((x) => x.triggeredByPatterns.includes("LOW_RECOVERY_RATE"))).toBe(false);
    expect(r.engineTrace.warnings).toContain("INSUFFICIENT_SAMPLE");
  });

  it("two logged events (one prior, one recent high): no SEVERITY_RISING, no clinician-review flag", () => {
    const r = prod([abc({ id: 1, occurredAt: ago(24 * 40), severity: "low" }), abc({ id: 2, occurredAt: ago(24), severity: "high" })], []);
    expect(r.scoredPatterns.some((p) => p.patternId === "SEVERITY_RISING")).toBe(false);
    expect(r.clinicianReviewRequired).toBe(false);
    expect(r.engineTrace.warnings).toContain("INSUFFICIENT_SAMPLE");
  });

  it("allow case: two recent highs vs a low prior still give an 'action' SEVERITY_RISING with confidence > 0", () => {
    const be = [
      ...[1, 2, 3, 4].map((i) => abc({ id: i, occurredAt: ago(24 * (35 + i)), severity: "low" })),
      ...[5, 6].map((i) => abc({ id: i, occurredAt: ago(24 * i), severity: "high" })),
    ];
    const sr = prod(be, []).scoredPatterns.find((p) => p.patternId === "SEVERITY_RISING");
    expect(sr?.severity).toBe("action");
    expect(sr!.engineConfidence).toBeGreaterThan(0);
  });

  it("no emitted pattern ever has confidence 0 (property over random logs)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ h: fc.integer({ min: 1, max: 55 * 24 }), s: fc.constantFrom("low", "medium", "high" as const), a: fc.constantFrom("transition", "noise", "waiting") }), { maxLength: 25 }),
        fc.array(fc.record({ h: fc.integer({ min: 1, max: 55 * 24 }), t: fc.constantFrom("communication_tap", "prompt_started", "prompt_completed", "regulation_enter_requested") }), { maxLength: 25 }),
        (as, ts) => {
          const be = as.map((e, i) => abc({ id: i + 1, occurredAt: ago(e.h), severity: e.s, antecedent: e.a }));
          const te = ts.map((e, i) => tablet({ id: i + 1, occurredAt: ago(e.h), eventType: e.t }));
          for (const r of [prod(be, te), legacy(be, te)]) {
            expect(r.patterns.every((p) => p.confidence > 0)).toBe(true);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("M3 SEVERITY_EASING needs two prior highs", () => {
  it("refuses on one prior high (legacy path, where EASING lives)", () => {
    const be = [abc({ id: 1, occurredAt: ago(24 * 40), severity: "high" }), abc({ id: 2, occurredAt: ago(24 * 41), severity: "low" }), abc({ id: 3, occurredAt: ago(24), severity: "low" })];
    expect(detectBehaviorPatterns(metrics(be, [])).some((p) => p.patternId === "SEVERITY_EASING")).toBe(false);
  });

  it("allows on two prior highs", () => {
    const be = [abc({ id: 1, occurredAt: ago(24 * 40), severity: "high" }), abc({ id: 2, occurredAt: ago(24 * 41), severity: "high" }), abc({ id: 3, occurredAt: ago(24), severity: "low" })];
    expect(detectBehaviorPatterns(metrics(be, [])).some((p) => p.patternId === "SEVERITY_EASING")).toBe(true);
  });
});
