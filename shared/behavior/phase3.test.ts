import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../server/storage";
import { carePlanPatchFromRecommendations, GOAL_TEXT_TEMPLATES } from "./carePlanPatch";
import { evaluateInterventionRecommendations } from "./interventionRules";
import { computeBehaviorRecommendations } from "./recommendations";
import { computeAdherence7d } from "./outcomes";
import type { RankedIntervention } from "./interventionRules";
import type { BehaviorEvent, TabletEvent } from "../schema";

const FIXED = new Date("2026-05-28T12:00:00.000Z");

function makeRec(interventionId: string, rank: number): RankedIntervention {
  return {
    interventionId: interventionId as RankedIntervention["interventionId"],
    rank,
    effectivePriority: rank * 10,
    title: interventionId,
    caregiverAction: "Do it",
    href: "/child",
    triggeredByPatterns: ["SEVERITY_RISING"],
    trace: [
      {
        ruleId: `SEVERITY_RISING→${interventionId}`,
        patternId: "SEVERITY_RISING",
        interventionId: interventionId as RankedIntervention["interventionId"],
        message: "test",
      },
    ],
  };
}

function abc(partial: Partial<BehaviorEvent> & Pick<BehaviorEvent, "id" | "occurredAt">): BehaviorEvent {
  return {
    childId: 1,
    antecedent: "noise",
    behavior: "covering ears",
    consequence: "quiet space",
    severity: "high",
    contextTags: [],
    notes: null,
    createdAt: partial.occurredAt,
    ...partial,
  };
}

describe("carePlanPatchFromRecommendations", () => {
  it("appends deterministic goal text for known interventions", () => {
    const result = carePlanPatchFromRecommendations([makeRec("ENABLE_REGULATION_MODE", 1)], [], {
      now: FIXED,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.append[0].interventionId).toBe("ENABLE_REGULATION_MODE");
    // Goal text v1.1.0 is plain words (owner decision 2026-10-27): the calm break, not "regulation mode".
    expect(result.value.append[0].goalText).toBe(GOAL_TEXT_TEMPLATES.ENABLE_REGULATION_MODE);
    expect(result.value.append[0].goalTextVersion).toBe("1.1.0");
  });

  it("skips already-active intervention", () => {
    const result = carePlanPatchFromRecommendations(
      [makeRec("ENABLE_REGULATION_MODE", 1)],
      [
        {
          id: 1,
          interventionId: "ENABLE_REGULATION_MODE",
          status: "active",
          appliedAt: FIXED,
          source: "rule_engine",
        },
      ],
      { now: FIXED },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.append).toHaveLength(0);
    expect(result.value.skip[0].reason).toBe("within_cooldown");
  });

  it("skips unknown intervention ids with no_template", () => {
    const fake = {
      ...makeRec("ENABLE_REGULATION_MODE", 1),
      interventionId: "NOT_IN_CATALOG" as RankedIntervention["interventionId"],
    };
    const result = carePlanPatchFromRecommendations([fake], [], { now: FIXED });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.append).toHaveLength(0);
    expect(result.value.skip).toEqual([
      expect.objectContaining({
        interventionId: "NOT_IN_CATALOG",
        reason: "no_template",
      }),
    ]);
  });

  it("returns INVALID_RANK when selectedRanks exceeds recommendations length", () => {
    const result = carePlanPatchFromRecommendations(
      [makeRec("ENABLE_REGULATION_MODE", 1)],
      [],
      { now: FIXED, selectedRanks: [2] },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({ code: "INVALID_RANK", rank: 2, maxRank: 1 });
  });

  it("returns DUPLICATE_RANK when selectedRanks has duplicates", () => {
    const result = carePlanPatchFromRecommendations(
      [makeRec("ENABLE_REGULATION_MODE", 1), makeRec("PREPARE_QUIET_SPACE", 2)],
      [],
      { now: FIXED, selectedRanks: [1, 1] },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({ code: "DUPLICATE_RANK", rank: 1 });
  });

  it("appends only selectedRanks", () => {
    const result = carePlanPatchFromRecommendations(
      [
        makeRec("ENABLE_REGULATION_MODE", 1),
        makeRec("PREPARE_QUIET_SPACE", 2),
        makeRec("LOG_ABC_WITH_CONTEXT_TAGS", 3),
      ],
      [],
      { now: FIXED, selectedRanks: [2] },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.append).toHaveLength(1);
    expect(result.value.append[0].interventionId).toBe("PREPARE_QUIET_SPACE");
  });
});

describe("storage cross-child isolation", () => {
  it("appendCarePlanItems does not affect other children", async () => {
    const storage = new MemoryStorage();
    await storage.appendCarePlanItems(1, [
      {
        goalText: "Test goal",
        interventionId: "ENABLE_REGULATION_MODE",
        sourcePatternId: "SEVERITY_RISING",
        sourceRuleId: "SEVERITY_RISING→ENABLE_REGULATION_MODE",
        reviewDate: FIXED,
        status: "active",
        source: "rule_engine",
        goalTextVersion: "1.0.0",
      },
    ]);
    const child2 = await storage.listCarePlanItems(2);
    expect(child2).toHaveLength(0);
  });

  it("completions are child-scoped", async () => {
    const storage = new MemoryStorage();
    await storage.recordInterventionCompletion(1, {
      interventionId: "ENABLE_REGULATION_MODE",
      completedAt: FIXED,
    });
    const child2 = await storage.getLastCompletionsByChild(2);
    expect(Object.keys(child2)).toHaveLength(0);
  });
});

describe("cooldown activation", () => {
  it("suppresses completed intervention on next evaluation", async () => {
    const storage = new MemoryStorage();
    const events: BehaviorEvent[] = [
      abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high" }),
      abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z"), severity: "high" }),
      abc({ id: 3, occurredAt: new Date("2026-05-25T10:00:00Z"), severity: "high" }),
    ];
    // M4: ENABLE_REGULATION_MODE here comes from LOW_RECOVERY_RATE, which needs a Talk channel in the window; this
    // tap follows no logged hard moment within 24 h.
    const tabletEvents: TabletEvent[] = [
      { id: 1, childId: 1, clientEventId: "te-1", eventType: "communication_tap", payload: {}, occurredAt: new Date("2026-05-20T10:00:00Z"), receivedAt: new Date("2026-05-20T10:00:00Z") } as TabletEvent,
    ];

    const before = computeBehaviorRecommendations({
      childId: 1,
      behaviorEvents: events,
      tabletEvents,
      now: FIXED,
    });

    expect(before.recommendations.some((r) => r.interventionId === "ENABLE_REGULATION_MODE")).toBe(true);

    await storage.recordInterventionCompletion(1, {
      interventionId: "ENABLE_REGULATION_MODE",
      completedAt: new Date("2026-05-28T10:00:00Z"),
    });

    const last = await storage.getLastCompletionsByChild(1);
    const after = computeBehaviorRecommendations({
      childId: 1,
      behaviorEvents: events,
      tabletEvents,
      now: FIXED,
      engineContext: {
        lastCompletedAtByIntervention: Object.fromEntries(
          Object.entries(last).map(([k, v]) => [k, v.toISOString()]),
        ),
      },
    });

    expect(
      after.suppressed.some(
        (s) => s.interventionId === "ENABLE_REGULATION_MODE" && s.reason === "cooldown",
      ),
    ).toBe(true);
    expect(after.recommendations.some((r) => r.interventionId === "ENABLE_REGULATION_MODE")).toBe(false);
  });
});

describe("stalled intervention (C-2 §3.1, BCBA approach)", () => {
  const patterns = [
    {
      patternId: "SEVERITY_RISING" as const,
      severity: "action" as const,
      confidence: 0.9,
      evidence: [],
      summary: "test",
    },
  ];
  const NOW = new Date("2026-05-28T12:00:00Z");
  const stalledContext = {
    now: NOW,
    carePlanByIntervention: {
      ENABLE_REGULATION_MODE: {
        appliedAt: new Date("2026-04-20T10:00:00Z").toISOString(),
        reviewDate: new Date("2026-05-20T10:00:00Z").toISOString(),
        goalText: "Offer regulation mode before escalation occurs.",
      },
    },
  };

  it("is marked stalled with a step-back tie-break weight, keeping its toolkit priority, when its review date passed untried", () => {
    // blm-ruleset-10 (docs/behavior/TOOLKIT_PRIORITY.md): the step-back is an ordering tie-break, never added to the
    // intervention's importance, so effectivePriority (= toolkit priority) is unchanged.
    const without = evaluateInterventionRecommendations({ patterns, context: { now: NOW }, applyOutcomeFeedback: true });
    const stalled = evaluateInterventionRecommendations({ patterns, context: stalledContext, applyOutcomeFeedback: true });
    const before = without.recommendations.find((r) => r.interventionId === "ENABLE_REGULATION_MODE");
    const after = stalled.recommendations.find((r) => r.interventionId === "ENABLE_REGULATION_MODE");
    expect(before).toBeDefined();
    expect(after).toBeDefined();
    expect(after!.effectivePriority).toBe(before!.effectivePriority);
    expect(after!.toolkitPriority).toBe(50);
    expect(before!.feedbackAdjustment).toBe(0);
    expect(after!.feedbackAdjustment).toBe(25);
    expect(after!.feedback).toMatchObject({ status: "stalled", reviewPrompt: "barriers" });
  });

  it("changes nothing with outcome feedback off", () => {
    const without = evaluateInterventionRecommendations({ patterns, context: { now: NOW } });
    const stalled = evaluateInterventionRecommendations({ patterns, context: stalledContext });
    expect(stalled.recommendations.map((r) => r.effectivePriority)).toEqual(without.recommendations.map((r) => r.effectivePriority));
  });
});

describe("computeAdherence7d", () => {
  it("caps rate at 1.0", () => {
    const recs = [makeRec("ENABLE_REGULATION_MODE", 1)];
    const completions = [
      { interventionId: "ENABLE_REGULATION_MODE", completedAt: FIXED },
      { interventionId: "ENABLE_REGULATION_MODE", completedAt: FIXED },
    ];
    const result = computeAdherence7d(completions, recs);
    expect(result.rate).toBeLessThanOrEqual(1);
    expect(result.recommendedCount).toBe(1);
  });
});
