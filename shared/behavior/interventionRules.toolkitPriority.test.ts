/** @vitest-environment node */
/**
 * docs/behavior/TOOLKIT_PRIORITY.md (blm-ruleset-10): toolkit priority is the canonical importance. Urgency,
 * confidence and outcome feedback are separate attributes that only break ties, so changing them can never silently
 * rewrite which intervention is more important. Eligibility and every safeguard are unchanged.
 */
import { describe, expect, it } from "vitest";
import { evaluateInterventionRecommendations, PATTERN_INTERVENTION_MAP, type RankedIntervention } from "./interventionRules";
import { TOOLKIT_PRIORITY } from "./engine/toolkitPriority";
import type { BehaviorPatternId, BehaviorPatternSeverity, DetectedPattern } from "./patternTaxonomy";

const NOW = new Date("2026-05-28T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const SEVERITIES: BehaviorPatternSeverity[] = ["action", "watch", "info"];
const CONFIDENCES = [0.1, 0.5, 0.9, 1];
const LIVE = (Object.keys(PATTERN_INTERVENTION_MAP) as BehaviorPatternId[]).filter((id) => PATTERN_INTERVENTION_MAP[id].length > 0);
const COMBOS: BehaviorPatternId[][] = [...LIVE.map((a) => [a]), ...LIVE.flatMap((a, i) => LIVE.slice(i + 1).map((b) => [a, b]))];

function pattern(patternId: BehaviorPatternId, severity: BehaviorPatternSeverity = "watch", confidence = 0.8): DetectedPattern {
  return { patternId, severity, confidence, title: patternId, summary: patternId, evidence: { windowDays: 28, count: 3 } };
}

function rank(patterns: DetectedPattern[], extra: Partial<Parameters<typeof evaluateInterventionRecommendations>[0]> = {}) {
  return evaluateInterventionRecommendations({ patterns, context: { now: NOW }, maxRecommendations: 10, ...extra });
}

const ids = (recs: RankedIntervention[]) => recs.map((r) => r.interventionId);

/** Every severity and confidence assignment for a combination of patterns. */
function variants(combo: BehaviorPatternId[]): DetectedPattern[][] {
  const out: DetectedPattern[][] = [];
  const walk = (i: number, acc: DetectedPattern[]) => {
    if (i === combo.length) return void out.push(acc);
    for (const s of SEVERITIES) for (const c of CONFIDENCES) walk(i + 1, [...acc, pattern(combo[i], s, c)]);
  };
  walk(0, []);
  return out;
}

describe("toolkit priority is the canonical importance", () => {
  it("across every pattern combination and every urgency/confidence assignment, the list is in toolkit-priority order", () => {
    let runs = 0;
    for (const combo of COMBOS) {
      for (const patterns of variants(combo)) {
        const { recommendations } = rank(patterns);
        runs++;
        for (const r of recommendations) {
          expect(r.toolkitPriority, r.interventionId).toBe(TOOLKIT_PRIORITY[r.interventionId].priority);
          expect(r.effectivePriority, r.interventionId).toBe(r.toolkitPriority);
        }
        const priorities = recommendations.map((r) => r.toolkitPriority!);
        expect(priorities, combo.join("+")).toEqual([...priorities].sort((a, b) => a - b));
      }
    }
    expect(runs).toBeGreaterThan(5000);
  });

  it("urgency and confidence never change which interventions are selected or the order of different priorities", () => {
    for (const combo of COMBOS) {
      const all = variants(combo).map((patterns) => rank(patterns).recommendations);
      const selected = (recs: RankedIntervention[]) => ids(recs).sort().join(",");
      // Group by toolkit priority: equal-priority interventions may swap (tie-break), different ones may not.
      const priorityGroups = (recs: RankedIntervention[]) =>
        recs.reduce<string[]>((groups, r) => {
          const key = String(r.toolkitPriority);
          if (groups[groups.length - 1]?.startsWith(`${key}:`)) groups[groups.length - 1] += `,${r.interventionId}`;
          else groups.push(`${key}:${r.interventionId}`);
          return groups;
        }, []).map((g) => g.split(":")[0] + ":" + g.split(":")[1].split(",").sort().join(","));
      for (const recs of all) {
        expect(selected(recs), combo.join("+")).toBe(selected(all[0]));
        expect(priorityGroups(recs), combo.join("+")).toEqual(priorityGroups(all[0]));
      }
    }
  });

  it("an action-level pattern does not lift its interventions above a more important one from an info-level pattern", () => {
    // Under blm-ruleset-9 the +30 info boost put PRE_TRANSITION_VISUAL_SCHEDULE (50 + 0) above REDUCE_TABLET_COMPLEXITY
    // (40 + 30); importance now wins regardless of urgency.
    const urgentLessImportant = pattern("A_B_HIGH_CORRELATION_ESCALATING", "action", 1);
    const calmMoreImportant = pattern("SEVERITY_RISING", "info", 0.1);
    const order = ids(rank([urgentLessImportant, calmMoreImportant]).recommendations);
    expect(order.indexOf("REDUCE_TABLET_COMPLEXITY")).toBeLessThan(order.indexOf("PRE_TRANSITION_VISUAL_SCHEDULE"));
    expect(order.indexOf("REDUCE_TABLET_COMPLEXITY")).toBe(0);
  });

  it("an intervention has the same toolkit priority whichever pattern made it eligible", () => {
    for (const patternId of ["SEVERITY_RISING", "LOW_RECOVERY_RATE", "REGULATION_REQUESTS_FREQUENT"] as const) {
      for (const severity of SEVERITIES) {
        const reg = rank([pattern(patternId, severity, 0.3)]).recommendations.find((r) => r.interventionId === "ENABLE_REGULATION_MODE");
        expect(reg?.toolkitPriority, `${patternId} ${severity}`).toBe(50);
        expect(reg?.effectivePriority, `${patternId} ${severity}`).toBe(50);
      }
    }
  });
});

describe("urgency, confidence and outcome feedback are separate attributes and break ties in that order", () => {
  // PRE_TRANSITION_VISUAL_SCHEDULE and ENABLE_REGULATION_MODE share toolkit priority 50.
  const viaPre = (s: BehaviorPatternSeverity, c: number) => pattern("A_B_HIGH_CORRELATION_ESCALATING", s, c);
  const viaReg = (s: BehaviorPatternSeverity, c: number) => pattern("SEVERITY_RISING", s, c);
  const tied = (recs: RankedIntervention[]) =>
    ids(recs).filter((id) => id === "PRE_TRANSITION_VISUAL_SCHEDULE" || id === "ENABLE_REGULATION_MODE");

  it("1. urgency: the more urgent of two equal-priority interventions goes first", () => {
    expect(tied(rank([viaPre("watch", 0.9), viaReg("action", 0.2)]).recommendations)).toEqual(["ENABLE_REGULATION_MODE", "PRE_TRANSITION_VISUAL_SCHEDULE"]);
    expect(tied(rank([viaPre("action", 0.2), viaReg("watch", 0.9)]).recommendations)).toEqual(["PRE_TRANSITION_VISUAL_SCHEDULE", "ENABLE_REGULATION_MODE"]);
  });

  it("2. confidence: with equal urgency, the higher-confidence one goes first", () => {
    expect(tied(rank([viaPre("watch", 0.9), viaReg("watch", 0.6)]).recommendations)).toEqual(["PRE_TRANSITION_VISUAL_SCHEDULE", "ENABLE_REGULATION_MODE"]);
    expect(tied(rank([viaPre("watch", 0.6), viaReg("watch", 0.9)]).recommendations)).toEqual(["ENABLE_REGULATION_MODE", "PRE_TRANSITION_VISUAL_SCHEDULE"]);
  });

  it("3. outcome feedback: with equal urgency and confidence, a stalled one goes after; it never drops below a less important one", () => {
    const stalled = {
      now: NOW,
      carePlanByIntervention: {
        ENABLE_REGULATION_MODE: { appliedAt: new Date(NOW.getTime() - 40 * DAY).toISOString(), reviewDate: new Date(NOW.getTime() - 10 * DAY).toISOString(), goalText: "A measurable goal" },
      },
    };
    const patterns = [viaPre("watch", 0.8), viaReg("watch", 0.8)];
    const fresh = rank(patterns, { applyOutcomeFeedback: true }).recommendations;
    const recs = rank(patterns, { context: stalled, applyOutcomeFeedback: true }).recommendations;
    expect(tied(fresh)).toEqual(["ENABLE_REGULATION_MODE", "PRE_TRANSITION_VISUAL_SCHEDULE"]);
    expect(tied(recs)).toEqual(["PRE_TRANSITION_VISUAL_SCHEDULE", "ENABLE_REGULATION_MODE"]);
    const reg = recs.find((r) => r.interventionId === "ENABLE_REGULATION_MODE")!;
    expect(reg).toMatchObject({ toolkitPriority: 50, effectivePriority: 50, feedbackAdjustment: 25 });
    expect(reg.feedback).toMatchObject({ status: "stalled", reviewPrompt: "barriers" });
    // Still ahead of every less important intervention (PREPARE_QUIET_SPACE 55, PAIR_ESCAPE 70, LOG_ABC 80, ...).
    const order = ids(recs);
    for (const r of recs.filter((x) => x.toolkitPriority! > 50)) expect(order.indexOf("ENABLE_REGULATION_MODE")).toBeLessThan(order.indexOf(r.interventionId));
  });

  it("4. intervention id: with everything else equal, the order is still fully deterministic", () => {
    const a = tied(rank([viaPre("watch", 0.8), viaReg("watch", 0.8)]).recommendations);
    const b = tied(rank([viaReg("watch", 0.8), viaPre("watch", 0.8)]).recommendations);
    expect(a).toEqual(["ENABLE_REGULATION_MODE", "PRE_TRANSITION_VISUAL_SCHEDULE"]);
    expect(b).toEqual(a);
  });

  it("reports urgency as the most urgent triggering severity and confidence as the highest triggering confidence", () => {
    const reg = rank([pattern("SEVERITY_RISING", "info", 0.9), pattern("LOW_RECOVERY_RATE", "action", 0.4)]).recommendations.find(
      (r) => r.interventionId === "ENABLE_REGULATION_MODE",
    )!;
    expect(reg).toMatchObject({ urgency: "action", confidence: 0.9, toolkitPriority: 50, toolkitPriorityStatus: "unconfirmed", feedbackAdjustment: 0 });
    expect(reg.triggeredByPatterns.sort()).toEqual(["LOW_RECOVERY_RATE", "SEVERITY_RISING"]);
  });

  it("with outcome feedback off (crisis path), feedback never orders anything and is not attached", () => {
    const stalled = {
      now: NOW,
      carePlanByIntervention: {
        ENABLE_REGULATION_MODE: { appliedAt: new Date(NOW.getTime() - 40 * DAY).toISOString(), reviewDate: new Date(NOW.getTime() - 10 * DAY).toISOString(), goalText: "g" },
      },
    };
    const patterns = [viaPre("watch", 0.8), viaReg("watch", 0.8)];
    const recs = rank(patterns, { context: stalled }).recommendations;
    expect(ids(recs)).toEqual(ids(rank(patterns).recommendations));
    expect(recs.every((r) => r.feedback === undefined && r.feedbackAdjustment === 0)).toBe(true);
  });
});

describe("eligibility and safeguards are unchanged", () => {
  it("every recommendation still carries the safety-gate decision, requires human review and is not applied", () => {
    for (const combo of COMBOS) {
      for (const r of rank(combo.map((p) => pattern(p, "action", 0.9))).recommendations) {
        expect(r.requiresHumanReview, r.interventionId).toBe(true);
        expect(r.applied, r.interventionId).toBe(false);
        expect(typeof r.eligible, r.interventionId).toBe("boolean");
        expect(r.reviewState, r.interventionId).toBeDefined();
        expect(r.evidenceTier, r.interventionId).toBeDefined();
      }
    }
  });

  it("a pattern still decides eligibility: an intervention appears only when a pattern that maps to it is present", () => {
    for (const combo of COMBOS) {
      const eligible = new Set(combo.flatMap((p) => PATTERN_INTERVENTION_MAP[p].map((r) => r.interventionId)));
      for (const r of rank(combo.map((p) => pattern(p))).recommendations) expect(eligible.has(r.interventionId), r.interventionId).toBe(true);
    }
  });

  it("cooldowns and pattern guards still suppress, whatever the urgency", () => {
    for (const severity of SEVERITIES) {
      const recent = rank([pattern("SEVERITY_RISING", severity, 1)], {
        context: { now: NOW, lastCompletedAtByIntervention: { ENABLE_REGULATION_MODE: new Date(NOW.getTime() - 2 * 60 * 60 * 1000).toISOString() } },
      });
      expect(ids(recent.recommendations)).not.toContain("ENABLE_REGULATION_MODE");
      expect(recent.suppressed).toContainEqual(expect.objectContaining({ interventionId: "ENABLE_REGULATION_MODE", reason: "cooldown" }));

      const guarded = rank([pattern("HIGH_PROMPT_DEPENDENCY", "action", 1), pattern("SEVERITY_RISING", severity, 0.1)]);
      expect(ids(guarded.recommendations)).not.toContain("START_SHORT_LEARN_LESSON");
      expect(guarded.suppressed).toContainEqual(expect.objectContaining({ interventionId: "START_SHORT_LEARN_LESSON", reason: "blocked_by_pattern" }));
    }
  });

  it("contraindications still apply, and the more important intervention is the one kept, whatever the urgency", () => {
    for (const severity of SEVERITIES) {
      for (const confidence of CONFIDENCES) {
        const { recommendations, suppressed } = rank([pattern("HIGH_PROMPT_DEPENDENCY", severity, confidence)]);
        expect(ids(recommendations)).toContain("REDUCE_TABLET_COMPLEXITY");
        expect(ids(recommendations)).not.toContain("START_SHORT_LEARN_LESSON");
        expect(suppressed).toContainEqual(expect.objectContaining({ interventionId: "START_SHORT_LEARN_LESSON", reason: "contraindication" }));
      }
    }
  });
});
