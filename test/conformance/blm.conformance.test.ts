/** @vitest-environment node */
/**
 * C-1 (docs/backlog/C-1-blm-governance-conformance.md): the BLM path as V1 requires it, checked from
 * outside the BLM wall. Runs the pipeline with production options (outcome feedback and the pattern
 * registry on, as server/behaviorPhase3.ts:286-287 sets them).
 *
 * `it.fails` cases state the INTENDED behaviour of an open finding: they pass while the defect is
 * present and fail the day it is fixed, so the fix has to update them deliberately.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runBehaviorPipeline, pipelineResultForGoldenMaster } from "@shared/behavior/engine/pipeline";
import { CACHE_IDENTITY_MANIFEST } from "@shared/behavior/engine/pipelineCacheIdentity";
import { GOLDEN_MASTER_FIXTURES, FIXED_NOW } from "@shared/behavior/engine/fixtures/goldenMaster";
import {
  evaluateInterventionRecommendations,
  PATTERN_INTERVENTION_MAP,
  type RecommendationEngineContext,
} from "@shared/behavior/interventionRules";
import type { DetectedPattern } from "@shared/behavior/patternTaxonomy";

const DAY = 24 * 60 * 60 * 1000;

function productionRun(fixture: (typeof GOLDEN_MASTER_FIXTURES)[number], engineContext?: RecommendationEngineContext) {
  return runBehaviorPipeline({
    childId: 1,
    behaviorEvents: fixture.behaviorEvents,
    tabletEvents: fixture.tabletEvents,
    windowDays: 28,
    now: FIXED_NOW,
    engineContext: engineContext ?? { now: FIXED_NOW },
    applyOutcomeFeedback: true,
    usePatternRegistry: true,
  });
}

/** A context with completions and applies, so the feedback loop actually runs. */
const busyContext: RecommendationEngineContext = {
  now: FIXED_NOW,
  lastCompletedAtByIntervention: { ENABLE_REGULATION_MODE: new Date(FIXED_NOW.getTime() - 2 * DAY).toISOString() },
  completionCountsSince28d: { ENABLE_REGULATION_MODE: 1 },
  recommendationCountsSince28d: { PREPARE_QUIET_SPACE: 4, ENABLE_REGULATION_MODE: 2 },
};

describe("BLM conformance (C-1)", () => {
  it("every recommendation carries the safety gate's decision and the rule ids that selected it", () => {
    let seen = 0;
    for (const fixture of GOLDEN_MASTER_FIXTURES) {
      for (const rec of productionRun(fixture, busyContext).recommendations) {
        seen += 1;
        expect(typeof rec.eligible, rec.interventionId).toBe("boolean");
        expect(typeof rec.reviewState, rec.interventionId).toBe("string");
        expect(rec.requiresHumanReview).toBe(true);
        expect(rec.applied).toBe(false);
        expect(rec.trace.length).toBeGreaterThan(0);
        for (const step of rec.trace) {
          expect(step.ruleId).toBe(`${step.patternId}→${rec.interventionId}`);
          expect(rec.triggeredByPatterns).toContain(step.patternId);
        }
      }
    }
    expect(seen, "the fixtures must produce recommendations, or this test checks nothing").toBeGreaterThan(0);
  });

  it("is deterministic with outcome feedback on: the same inputs give the same caregiver-facing result", () => {
    for (const fixture of GOLDEN_MASTER_FIXTURES) {
      const a = pipelineResultForGoldenMaster(productionRun(fixture, busyContext));
      const b = pipelineResultForGoldenMaster(productionRun(fixture, busyContext));
      expect(b, fixture.id).toEqual(a);
    }
  });

  it("takes no retrieval or evidence input: the baseline RAG-1 must keep (ADR-015)", () => {
    // Every pipeline input is listed in the cache identity manifest (its own test enforces that). An
    // evidence, retrieval or RAG input would change selection, which ADR-015 forbids in V1.
    const inputs = Object.keys(CACHE_IDENTITY_MANIFEST);
    expect(inputs.filter((k) => /evidence|retriev|rag|citation|source/i.test(k))).toEqual([]);
  });

  it("every live pattern → intervention pair has a row in the behaviour evidence map", () => {
    const doc = readFileSync(join(__dirname, "../../docs/behavior-evidence-map.md"), "utf8");
    // Only the pattern table; the intervention cross-reference table below it is keyed differently.
    const patternTable = doc.split("## Intervention catalog cross-reference")[0];
    const rows = new Map(
      patternTable
        .split("\n")
        .filter((l) => /^\|\s*[A-Z_]+\s*\|/.test(l))
        .map((l) => l.split("|").map((c) => c.trim()))
        .map((cells) => [cells[1], cells[2]] as const),
    );
    expect(rows.size, "the evidence map table was not parsed").toBeGreaterThanOrEqual(Object.keys(PATTERN_INTERVENTION_MAP).length);
    const missing: string[] = [];
    for (const [patternId, rules] of Object.entries(PATTERN_INTERVENTION_MAP)) {
      for (const rule of rules) {
        if (!(rows.get(patternId) ?? "").includes(rule.interventionId)) missing.push(`${patternId}→${rule.interventionId}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe("feedback is per intervention (C-1 F1 / C-2 §3.1): pattern confidence comes from observations only", () => {
  const pattern = (patternId: DetectedPattern["patternId"]): DetectedPattern => ({
    patternId,
    severity: "watch",
    confidence: 0.8,
    title: patternId,
    summary: patternId,
    evidence: { windowDays: 28, count: 3 },
  });

  /** Pattern confidences from the full pipeline as production runs it (outcome feedback on). */
  const confidences = (engineContext: RecommendationEngineContext) =>
    productionRun(GOLDEN_MASTER_FIXTURES.find((f) => f.id === "severity_rising")!, engineContext).scoredPatterns.map(
      (p) => [p.patternId, p.engineConfidence],
    );

  it("F1: a completion does not change any pattern's confidence", () => {
    const quiet = confidences({ now: FIXED_NOW });
    expect(quiet.length).toBeGreaterThan(0);
    const afterCompletion = confidences({
      now: FIXED_NOW,
      lastCompletedAtByIntervention: { CELEBRATE_STEADY_COMMUNICATION: new Date(FIXED_NOW.getTime() - DAY).toISOString() },
      completionCountsSince28d: { CELEBRATE_STEADY_COMMUNICATION: 1 },
    });
    expect(afterCompletion).toEqual(quiet);
  });

  it("F1: repeated applies do not change any pattern's confidence", () => {
    const quiet = confidences({ now: FIXED_NOW });
    const afterApplies = confidences({ now: FIXED_NOW, recommendationCountsSince28d: { CELEBRATE_STEADY_COMMUNICATION: 5 }, completionCountsSince28d: {} });
    expect(afterApplies).toEqual(quiet);
  });

  const rank = (ctx: RecommendationEngineContext, feedback = true) =>
    evaluateInterventionRecommendations({
      patterns: [pattern("SEVERITY_RISING")],
      context: { now: FIXED_NOW, ...ctx },
      applyOutcomeFeedback: feedback,
      maxRecommendations: 10,
    }).recommendations;

  const inPlan = (addedDaysAgo: number, reviewInDays: number) => ({
    appliedAt: new Date(FIXED_NOW.getTime() - addedDaysAgo * DAY).toISOString(),
    reviewDate: new Date(FIXED_NOW.getTime() + reviewInDays * DAY).toISOString(),
    goalText: "A measurable goal",
  });

  it("F4: a stalled intervention (review date passed, not tried since added) asks what is in the way and keeps its importance", () => {
    // blm-ruleset-10 (docs/behavior/TOOLKIT_PRIORITY.md): stalling is a tie-break after toolkit priority, urgency and
    // confidence. It never drops an intervention below a less important one; it steps back only behind equal ones.
    const before = rank({});
    const stalledId = before[0].interventionId;
    const after = rank({ carePlanByIntervention: { [stalledId]: inPlan(40, -10) } });

    const stalled = after.find((r) => r.interventionId === stalledId)!;
    expect(stalled.effectivePriority).toBe(before[0].effectivePriority);
    expect(stalled.feedbackAdjustment).toBe(25);
    expect(stalled.feedback).toMatchObject({ status: "stalled", reviewPrompt: "barriers", suggestedTarget: "A measurable goal" });
    const ids = after.map((r) => r.interventionId);
    for (const r of after.filter((x) => x.effectivePriority > stalled.effectivePriority)) {
      expect(ids.indexOf(stalledId), r.interventionId).toBeLessThan(ids.indexOf(r.interventionId));
    }
  });

  it("F1: each intervention's feedback comes from its own records only", () => {
    const ids = rank({}).map((r) => r.interventionId);
    const [done, planned, untouched] = ids;
    const recs = rank({
      lastCompletedAtByIntervention: { [done]: new Date(FIXED_NOW.getTime() - 2 * DAY).toISOString() },
      carePlanByIntervention: { [done]: inPlan(10, 20), [planned]: inPlan(5, 25) },
    });
    const byId = new Map(recs.map((r) => [r.interventionId, r]));
    expect(byId.get(done)?.feedback?.status).toBe("practising");
    expect(byId.get(done)?.feedback?.lastCompletedAt).toBeDefined();
    expect(byId.get(planned)?.feedback).toMatchObject({ status: "in_plan", nextReviewAt: inPlan(5, 25).reviewDate.slice(0, 10) });
    expect(byId.get(untouched)?.feedback?.status).toBe("new");
    expect(byId.get(untouched)?.feedback?.nextReviewAt).toBeUndefined();
    // Nothing in one intervention's records moves another: only the stalled rule changes a priority.
    const base = new Map(rank({}).map((r) => [r.interventionId, r.effectivePriority]));
    for (const r of recs) expect(r.effectivePriority, r.interventionId).toBe(base.get(r.interventionId));
  });

  it("without outcome feedback (crisis path), nothing is adjusted and no feedback is attached", () => {
    const stalledId = rank({}, false)[0].interventionId;
    const recs = rank({ carePlanByIntervention: { [stalledId]: inPlan(40, -10) } }, false);
    expect(recs.find((r) => r.interventionId === stalledId)?.effectivePriority).toBe(rank({}, false)[0].effectivePriority);
    expect(recs.every((r) => r.feedback === undefined)).toBe(true);
  });
});
