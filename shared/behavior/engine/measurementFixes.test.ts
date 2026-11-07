/**
 * Measurement fixes (docs/behavior/BLM_MEASUREMENT_FIXES.md): M2, M3, M4, M5, M5-M6, M6, M10, M11, M12. Each test failed before its fix
 * (the C0 audit reproductions, inverted) and names which rule refused and what came back.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { runBehaviorPipeline } from "./pipeline";
import { evaluateInterventionRecommendations } from "../interventionRules";
import { computePatternMetrics, detectBehaviorPatterns } from "../patternDetection";
import { generateInferences } from "../inferenceEngine";
import { mergeAnalyticsConfig } from "../analytics/config";
import { PATTERN_PLAIN_NAMES, PATTERN_TAXONOMY_META, type DetectedPattern } from "../patternTaxonomy";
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
function pattern(patternId: DetectedPattern["patternId"], o: Partial<DetectedPattern> = {}): DetectedPattern {
  return { patternId, severity: "watch", confidence: 0.8, title: patternId, summary: patternId, evidence: { windowDays: 28, count: 3 }, ...o };
}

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

describe("M4 LOW_RECOVERY_RATE abstains when there is no communication channel", () => {
  const highs = [abc({ id: 1, occurredAt: ago(30), severity: "high" }), abc({ id: 2, occurredAt: ago(80), severity: "high" })];

  it("no tablet data: not emitted (registry and legacy), no regulation suggestions from it", () => {
    for (const r of [prod(highs, []), legacy(highs, [])]) {
      expect(ids(r)).not.toContain("LOW_RECOVERY_RATE");
      expect(r.recommendations.some((x) => x.triggeredByPatterns.includes("LOW_RECOVERY_RATE"))).toBe(false);
    }
  });

  it("R1 (urgent review) does not fire on rising severity when there is no Talk channel", () => {
    const be = [
      ...[1, 2, 3, 4].map((i) => abc({ id: i, occurredAt: ago(24 * (35 + i)), severity: "low" })),
      ...[5, 6, 7].map((i) => abc({ id: i, occurredAt: ago(24 * i), severity: "high" })),
    ];
    const r = prod(be, []);
    expect(r.scoredPatterns.some((p) => p.patternId === "SEVERITY_RISING")).toBe(true);
    expect(r.analysis.inferences.map((i) => i.ruleId)).not.toContain("R1");
  });

  it("R1 allow case: rising severity and a channel with almost no Talk after hard moments", () => {
    const be = [
      ...[1, 2, 3, 4].map((i) => abc({ id: i, occurredAt: ago(24 * (35 + i)), severity: "low" })),
      ...[5, 6, 7].map((i) => abc({ id: i, occurredAt: ago(24 * i), severity: "high" })),
    ];
    const te = [tablet({ id: 1, occurredAt: ago(24 * 20), eventType: "communication_tap" })];
    expect(prod(be, te).analysis.inferences.map((i) => i.ruleId)).toContain("R1");
  });

  it("taps only outside the window (near-miss exposure): not emitted", () => {
    const old = [tablet({ id: 1, occurredAt: ago(24 * 40), eventType: "communication_tap" })];
    expect(ids(prod(highs, old))).not.toContain("LOW_RECOVERY_RATE");
  });

  it("allow case: a channel exists, but no Talk use followed the logged moments -> emitted", () => {
    const te = [tablet({ id: 1, occurredAt: ago(100), eventType: "communication_tap" })];
    const r = prod(highs, te);
    expect(ids(r)).toContain("LOW_RECOVERY_RATE");
  });
});

describe("M5/M7/M8/M9 copy says what is measured", () => {
  const banned = /recover|often precedes|communicating steadily|asks for a break|high-severity entries|prompt depend/i;

  it("labels and plain names do not claim recovery, temporal order, communication competence or prompt level", () => {
    for (const id of ["LOW_RECOVERY_RATE", "A_B_HIGH_CORRELATION", "A_B_HIGH_CORRELATION_ESCALATING", "ENGAGEMENT_STEADY", "REGULATION_REQUESTS_FREQUENT", "HIGH_PROMPT_DEPENDENCY", "HIGH_CONTEXT_TAG_LOAD"] as const) {
      expect(PATTERN_PLAIN_NAMES[id], id).not.toMatch(banned);
      expect(PATTERN_TAXONOMY_META[id].label, id).not.toMatch(banned);
    }
  });

  it("emitted summaries and titles do not either (A-B, recovery, tag, prompt, regulation, steady)", () => {
    const be = [
      ...[1, 2, 3].map((i) => abc({ id: i, occurredAt: ago(10 * i), severity: "high", antecedent: "transition", contextTags: ["noise"] })),
    ];
    const te = [
      tablet({ id: 1, occurredAt: ago(200), eventType: "communication_tap" }),
      ...[2, 3, 4].map((i) => tablet({ id: i, occurredAt: ago(300 + i), eventType: "prompt_started" })),
      ...[5, 6].map((i) => tablet({ id: i, occurredAt: ago(400 + i), eventType: "regulation_enter_requested" })),
    ];
    for (const r of [prod(be, te), legacy(be, te)]) {
      expect(r.patterns.length).toBeGreaterThan(2);
      for (const p of r.patterns) {
        expect(`${p.title} ${p.summary}`, p.patternId).not.toMatch(banned);
      }
    }
  });
  it("the non-escalating A-B summary is descriptive too (registry and legacy)", () => {
    const be = [1, 2].map((i) => abc({ id: i, occurredAt: ago(10 * i), severity: "medium", antecedent: "transition" }));
    for (const r of [prod(be, []), legacy(be, [])]) {
      const ab = r.patterns.find((p) => p.patternId === "A_B_HIGH_CORRELATION");
      expect(ab?.summary).toMatch(/^Logged 2 times in 28 days with "transition" noted as what happened before/);
      expect(ab?.summary).not.toMatch(banned);
    }
  });
});

describe("M6 regulation is counted in calm-break openings", () => {
  it("one calm break (open + ready for more) is one, so REGULATION_REQUESTS_FREQUENT does not fire", () => {
    const te = [tablet({ id: 1, occurredAt: ago(5), eventType: "regulation_enter_requested" }), tablet({ id: 2, occurredAt: ago(4), eventType: "regulation_exit_requested" })];
    expect(metrics([], te).tabletEngagement.regulationRequests).toBe(1);
    expect(ids(legacy([], te))).not.toContain("REGULATION_REQUESTS_FREQUENT");
  });

  it("allow case: two openings fire it", () => {
    const te = [5, 50].map((h, i) => tablet({ id: i + 1, occurredAt: ago(h), eventType: "regulation_enter_requested" }));
    expect(ids(legacy([], te))).toContain("REGULATION_REQUESTS_FREQUENT");
  });
});

describe("M10 A-B order is deterministic on ties", () => {
  it("event order does not change instance keys or the gate's sign-off key (trace[0].ruleId)", () => {
    const t = ago(1);
    const rows = [["medium", "waiting"], ["high", "noise"], ["high", "noise"], ["medium", "waiting"], ["medium", "waiting"], ["medium", "noise"]] as const;
    const be = rows.map(([s, a], i) => abc({ id: i + 1, occurredAt: t, severity: s, antecedent: a }));
    const view = (xs: BehaviorEvent[]) => {
      const r = prod(xs, []);
      return {
        keys: r.patterns.map((p) => `${p.patternId}:${p.evidence.instanceKey ?? ""}`),
        gateKey: r.recommendations.map((x) => [x.interventionId, x.trace[0].ruleId, x.triggeredByPatterns]),
      };
    };
    expect(view([...be].reverse())).toEqual(view(be));
  });
});

describe("M11 R2 antecedent review is reachable", () => {
  it("three qualifying antecedents produce R2; two do not", () => {
    const mk = (ants: string[]) => ants.flatMap((a, j) => [0, 1].map((k) => abc({ id: j * 10 + k + 1, occurredAt: ago(5 + j * 10 + k), antecedent: a, severity: "medium" })));
    const run = (ants: string[]) => {
      const m = metrics(mk(ants), []);
      return generateInferences({ insights: detectBehaviorPatterns(m), metrics: m, config, learnerProfile: null, skillState: new Map(), promptLevelDistribution: { full: 0, partial: 0, independent: 0, total: 0 } as never }).map((i) => i.ruleId);
    };
    expect(run(["transition", "noise", "waiting"])).toContain("R2");
    expect(run(["transition", "noise"])).not.toContain("R2");
  });
});

describe("M12 suppression bookkeeping", () => {
  it("an emitted intervention is never also listed as suppressed", () => {
    const r = evaluateInterventionRecommendations({
      patterns: [pattern("A_B_HIGH_CORRELATION"), pattern("A_B_HIGH_CORRELATION_ESCALATING", { severity: "action" })],
      context: { now: NOW, lastCompletedAtByIntervention: { PRE_TRANSITION_VISUAL_SCHEDULE: ago(18).toISOString() } },
    });
    expect(r.recommendations.some((x) => x.interventionId === "PRE_TRANSITION_VISUAL_SCHEDULE")).toBe(true);
    expect(r.suppressed.some((s) => s.interventionId === "PRE_TRANSITION_VISUAL_SCHEDULE")).toBe(false);
  });

  it("one entry per (intervention, reason) when several paths suppress it", () => {
    const r = evaluateInterventionRecommendations({
      patterns: [pattern("A_B_HIGH_CORRELATION"), pattern("A_B_HIGH_CORRELATION_ESCALATING")],
      context: { now: NOW, lastCompletedAtByIntervention: { PRE_TRANSITION_VISUAL_SCHEDULE: ago(2).toISOString() } },
    });
    expect(r.suppressed.filter((s) => s.interventionId === "PRE_TRANSITION_VISUAL_SCHEDULE")).toHaveLength(1);
    expect(r.suppressed[0].reason).toBe("cooldown");
  });
});

describe("M5-M6 copy says what is measured (Talk use after hard moments, calm-break openings)", () => {
  const banned = /recover|asks for a break|regulation enter\/exit/i;

  it("labels and plain names do not claim recovery or that the child asked", () => {
    for (const id of ["LOW_RECOVERY_RATE", "REGULATION_REQUESTS_FREQUENT"] as const) {
      expect(PATTERN_PLAIN_NAMES[id], id).not.toMatch(banned);
      expect(PATTERN_TAXONOMY_META[id].label, id).not.toMatch(banned);
    }
  });

  it("emitted titles and summaries do not either (registry and legacy)", () => {
    const be = [abc({ id: 1, occurredAt: ago(30), severity: "high" }), abc({ id: 2, occurredAt: ago(80), severity: "high" })];
    const te = [
      tablet({ id: 1, occurredAt: ago(200), eventType: "communication_tap" }),
      ...[5, 6].map((i) => tablet({ id: i, occurredAt: ago(400 + i), eventType: "regulation_enter_requested" })),
    ];
    for (const r of [prod(be, te), legacy(be, te)]) {
      const shown = r.patterns.filter((p) => p.patternId === "LOW_RECOVERY_RATE" || p.patternId === "REGULATION_REQUESTS_FREQUENT");
      expect(shown.length).toBeGreaterThan(0);
      for (const p of shown) {
        expect(`${p.title} ${p.summary}`, p.patternId).not.toMatch(banned);
      }
    }
  });
});
