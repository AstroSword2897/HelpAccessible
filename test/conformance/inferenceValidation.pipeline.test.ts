/** @vitest-environment node */
/**
 * B5 in the pipeline (docs/behavior/INFERENCE_STATE_VALIDATION.md §2, §4, §7). Synthetic events only.
 * Every generated inference passes through validation; only permitted ones reach consumers; B6 is unaffected.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { runBehaviorPipeline } from "@shared/behavior/engine/pipeline";
import { evaluateInterventionRecommendations } from "@shared/behavior/interventionRules";
import type { LearnerProfile, SkillState } from "@shared/behavior/journey/types";
import type { BehaviorEvent, TabletEvent } from "@shared/schema";
import { pipelineResultToRecommendations } from "../../server/behaviorPipelineCache";

const NOW = new Date("2026-05-28T12:00:00.000Z");

function abc(id: number, occurredAt: string, severity: BehaviorEvent["severity"], antecedent = "noise in hallway", behavior = "covering ears"): BehaviorEvent {
  const at = new Date(occurredAt);
  return {
    id, childId: 1, antecedent, behavior, consequence: "quiet space offered", severity, contextTags: [], notes: null,
    durationMs: null, endedAt: null, settingFamiliarity: "known", personFamiliarity: "known", analysisPeriod: "intervention",
    occurredAt: at, createdAt: at,
  } as BehaviorEvent;
}

const tap = (id: number, occurredAt: string): TabletEvent =>
  ({ id, childId: 1, clientEventId: `c-${id}`, eventType: "communication_tap", payload: {}, occurredAt: new Date(occurredAt), receivedAt: new Date(occurredAt) }) as TabletEvent;

/** Rising high-severity share with little Talk after hard moments (the R1 fixture used in analytics.test.ts). */
const R1_EVENTS: BehaviorEvent[] = [
  abc(1, "2026-05-27T10:00:00Z", "high"),
  abc(2, "2026-05-26T10:00:00Z", "high"),
  abc(3, "2026-05-25T10:00:00Z", "high"),
  abc(4, "2026-05-12T10:00:00Z", "high"),
  abc(5, "2026-05-11T10:00:00Z", "medium"),
  abc(6, "2026-04-15T10:00:00Z", "medium"),
  abc(7, "2026-04-16T10:00:00Z", "medium"),
  abc(8, "2026-04-17T10:00:00Z", "medium"),
  abc(9, "2026-04-18T10:00:00Z", "high"),
];
const R1_TAPS = [tap(1, "2026-05-20T10:00:00Z")];

const profile = (overrides: Partial<LearnerProfile> = {}): LearnerProfile => ({
  childId: 1,
  reinforcerCategories: ["social:praise", "tangible:preferred_toy"],
  regulationStrategies: ["deep breaths"],
  knownDifficultyContexts: ["transition"],
  availableSettings: ["home", "park"],
  highAversionTriggers: ["noise in hallway"],
  updatedAt: new Date("2026-05-01T00:00:00.000Z"),
  ...overrides,
});

const skill = (overrides: Partial<SkillState> = {}): SkillState => ({
  targetId: 7, label: "Request a break", domain: "communication", phase: "acquisition", promptDependencyLevel: "partial",
  masteryMet: false, maintainedSince: null, consecutiveAccurateSessions: 1, consecutivePartialSessions: 6, accuracyLast5Sessions: 0.6,
  lastSessionDate: new Date("2026-05-27T10:00:00.000Z"), generalizationTrialCount: 0, allKnownSettings: true, notes: [],
  proposedPhase: "acquisition", phaseIsProposal: false, ...overrides,
});

const run = (overrides: Partial<Parameters<typeof runBehaviorPipeline>[0]> = {}) =>
  runBehaviorPipeline({ childId: 1, behaviorEvents: R1_EVENTS, tabletEvents: R1_TAPS, windowDays: 28, now: NOW, usePatternRegistry: true, applyOutcomeFeedback: true, ...overrides });

const permittedOf = (result: ReturnType<typeof run>) =>
  result.inferenceValidation.filter((v) => v.permittedDownstream).map((v) => v.ruleId);

describe("B5 in runBehaviorPipeline", () => {
  it("validates every generated inference once; consumers get only the permitted ones, in order", () => {
    const result = run({ learnerProfile: profile(), skillState: new Map([[7, skill({ lastSessionDate: new Date("2026-02-01T10:00:00Z") })]]), inferenceRulesPhase4b: true });

    const ids = result.inferenceValidation.map((v) => v.inferenceId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(result.inferenceValidation.map((v) => v.ruleId)).toEqual(expect.arrayContaining(["R1", "R6"]));
    // R6 rests on a streak that ended before the window: withheld, kept for audit.
    const r6 = result.inferenceValidation.find((v) => v.ruleId === "R6")!;
    expect([r6.status, r6.reasonCodes, r6.downstream]).toEqual(["uncertain", ["SKILL_STATE_STALE"], "withheld"]);
    expect(result.analysis.inferences.map((i) => i.ruleId)).toEqual(permittedOf(result));
    expect(result.analysis.inferences.some((i) => i.ruleId === "R6")).toBe(false);
    expect(result.analysis.inferenceValidation).toEqual(result.inferenceValidation);
    expect(result.engineTrace.inferenceValidation).toEqual(result.inferenceValidation);
    expect(result.engineTrace.humanSummary).toContain("1 inference(s) withheld from recommendations after checking them against current state (SKILL_STATE_STALE).");
  });

  it("current skill state lets a consistent prompt-fading inference through", () => {
    const result = run({ learnerProfile: profile(), skillState: new Map([[7, skill()]]), inferenceRulesPhase4b: true });
    const r6 = result.inferenceValidation.find((v) => v.ruleId === "R6")!;
    expect([r6.status, r6.downstream]).toEqual(["consistent", "actionable"]);
    expect(result.analysis.inferences.find((i) => i.ruleId === "R6")?.skillTargetId).toBe(7);
  });

  it("a cut-off tablet history keeps R1 as a qualified safety hold: review still required, recommendations unchanged", () => {
    const clean = run({ learnerProfile: profile() });
    const truncated = run({
      learnerProfile: profile(),
      loadMeta: { eventsTruncated: true, abcEventsTruncated: false, eventsLoadedAbc: 9, eventsInWindowAbc: 9, eventsLoadedTablet: 1, eventsInWindowTablet: 1 },
    });

    const r1Clean = clean.inferenceValidation.find((v) => v.ruleId === "R1")!;
    const r1 = truncated.inferenceValidation.find((v) => v.ruleId === "R1")!;
    // One Talk tap in the window: the recovery measure itself reports low confidence, so R1 is already qualified.
    expect([r1Clean.status, r1Clean.reasonCodes, r1Clean.downstream]).toEqual(["uncertain", ["RECOVERY_CONFIDENCE_LOW"], "safety_hold_only"]);
    expect([r1.status, r1.reasonCodes, r1.downstream, r1.requiresHumanReview]).toEqual([
      "uncertain",
      ["TABLET_EVENTS_TRUNCATED", "RECOVERY_CONFIDENCE_LOW"],
      "safety_hold_only",
      true,
    ]);

    // The concern is not dismissed: same inference, same priority, same review flag.
    expect(truncated.analysis.inferences).toEqual(clean.analysis.inferences);
    expect(truncated.analysis.inferences.find((i) => i.ruleId === "R1")?.priority).toBe(0);
    expect(truncated.clinicianReviewRequired).toBe(true);
    expect(truncated.engineTrace.humanSummary).toContain("Clinical review suggested (evidence qualified: TABLET_EVENTS_TRUNCATED, RECOVERY_CONFIDENCE_LOW)");

    // 9. Pattern recommendations do not depend on the inference's validation status.
    expect(truncated.recommendations).toEqual(clean.recommendations);
    expect(truncated.suppressed).toEqual(clean.suppressed);
  });

  it("B6 output equals running B6 directly on the same patterns", () => {
    const result = run({ learnerProfile: profile(), skillState: new Map([[7, skill()]]), inferenceRulesPhase4b: true });
    const direct = evaluateInterventionRecommendations({ patterns: result.patterns, context: { now: NOW }, applyOutcomeFeedback: true });
    expect(result.recommendations).toEqual(direct.recommendations);
    for (const rec of result.recommendations) {
      expect([rec.requiresHumanReview, rec.applied]).toEqual([true, false]);
    }
  });

  it("abstention withholds every inference, as before, but records each with the abstention reason", () => {
    const result = run({
      learnerProfile: profile(),
      skillState: new Map([[7, skill()]]),
      inferenceRulesPhase4b: true,
      loadMeta: { eventsTruncated: true, abcEventsTruncated: true, eventsLoadedAbc: 9, eventsInWindowAbc: 9, eventsLoadedTablet: 1, eventsInWindowTablet: 1 },
    });
    expect(result.measurementQuality.status).toBe("abstained");
    expect(result.analysis.inferences).toEqual([]);
    expect(result.recommendations).toEqual([]);
    expect(result.inferenceValidation.length).toBeGreaterThan(0);
    for (const v of result.inferenceValidation) {
      expect(v.downstream).toBe("withheld");
      expect(v.reasonCodes).toContain("MEASUREMENT_ABSTAINED");
      expect(v.missingEvidence).toContain("measurement:EVENTS_TRUNCATED");
    }
    expect(result.engineTrace.humanSummary).toMatch(/^Recommendation withheld because the available observations were insufficient/);
  });

  it("crisis (safety) evaluation never abstains, so R1 still reaches review on a cut-off ABC history", () => {
    const result = run({
      learnerProfile: profile(),
      safetyEvaluation: true,
      applyOutcomeFeedback: false,
      loadMeta: { eventsTruncated: true, abcEventsTruncated: true, eventsLoadedAbc: 9, eventsInWindowAbc: 9, eventsLoadedTablet: 1, eventsInWindowTablet: 1 },
    });
    const r1 = result.inferenceValidation.find((v) => v.ruleId === "R1")!;
    expect(r1.reasonCodes).toContain("ABC_EVENTS_TRUNCATED");
    expect(r1.downstream).toBe("safety_hold_only");
    expect(result.clinicianReviewRequired).toBe(true);
  });

  it("is deterministic for identical inputs", () => {
    const input = { learnerProfile: profile(), skillState: new Map([[7, skill()]]), inferenceRulesPhase4b: true };
    expect(JSON.stringify(run(input).inferenceValidation)).toBe(JSON.stringify(run(input).inferenceValidation));
  });

  it("the recommendations HTTP response never carries validation details, even with the engine trace", () => {
    const result = run({ learnerProfile: profile() });
    const body = pipelineResultToRecommendations(result, true);
    expect(body.engineTrace).toBeDefined();
    expect(body.engineTrace).not.toHaveProperty("inferenceValidation");
    expect(JSON.stringify(body)).not.toContain("validatorVersion");
  });

  it("no production code generates inferences outside runBehaviorPipeline", () => {
    const root = join(__dirname, "../..");
    const callers: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === "node_modules" || name.startsWith(".")) continue;
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && readFileSync(path, "utf8").includes("generateInferences(")) {
          callers.push(relative(root, path));
        }
      }
    };
    for (const dir of ["shared", "server", "client/src", "scripts"]) walk(join(root, dir));
    expect(callers.sort()).toEqual(["shared/behavior/engine/pipeline.ts", "shared/behavior/inferenceEngine.ts"]);
  });
});
