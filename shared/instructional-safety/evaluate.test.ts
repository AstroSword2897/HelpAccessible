import { describe, expect, it } from "vitest";
import { ADAPTIVE_LANDSCAPES } from "@shared/adaptive/landscapes";
import { deriveUiContract } from "@shared/adaptive/uiContract";
import { createAdaptiveStateVector } from "@shared/adaptive/reducer";
import { compileAdaptivePolicies, evaluateCompiledPolicies, ADAPTIVE_POLICY_RULES } from "@shared/adaptive/policies";
import { canAutoApply, commit } from "./commit";
import type { InstructionalCandidate } from "./candidate";
import {
  EVALUATE_STEPS,
  SAFETY_CRITICAL_ACTION_IDS,
  defaultInstructionalSafetyFlags,
  evaluate,
} from "./evaluate";
import { explanationContainsBannedLanguage } from "./bannedExplanation";
import { INSTRUCTIONAL_EXPLANATION_TEMPLATES } from "./explanations";
import { migrateV1AdaptiveState } from "./compat/v1State";
import { filterEvaluationByDecisions, resolveGatedAdaptiveView } from "./gate";
import {
  BANNED_INSTRUCTIONAL_ML_TARGETS,
  PERMITTED_INSTRUCTIONAL_ML_TARGET_CLASSES,
} from "./mlTargetLabels";
import { STRATEGY_REGISTRY } from "./strategyRegistry";
import {
  AUTO_LANDSCAPE_ACTION_IDS,
  AUTO_PROGRESSION_ACTION_IDS,
  CHOICE_FLOOR_ACTION_IDS,
  NON_INSTRUCTIONAL_DISPLAY_ACTION_IDS,
} from "./strategyMaps";
import { learnerSupportActionSchema } from "./learnerSupportActions";
import type { InstructionalSafetyDecision } from "./decision";
import { reduceAdaptiveState } from "@shared/adaptive/reducer";
import { ADAPTIVE_EVENT_SCHEMA_VERSION } from "@shared/adaptive/constants";

const compiled = compileAdaptivePolicies(ADAPTIVE_POLICY_RULES);

function ctx(overrides: Partial<ReturnType<typeof baseCtx>> = {}) {
  return { ...baseCtx(), ...overrides };
}

function baseCtx() {
  return {
    childId: 1,
    flags: defaultInstructionalSafetyFlags(),
    choiceLimitCap: 4,
    learnerOptIn: false,
  };
}

function policyCandidate(actionId: string, payload: unknown): InstructionalCandidate {
  return { source: "adaptive_policy", actionId, payload };
}

describe("evaluate", () => {
  it("snapshots EVALUATE_STEPS order", () => {
    expect(EVALUATE_STEPS).toEqual([
      "banned_ml_target",
      "learner_support",
      "communication_safety",
      "choice_limit",
      "safety_critical_halt",
      "pilot_halt",
      "auto_landscape_progression",
      "safety_critical_allowlist",
      "unmapped_strategy",
      "registry",
      "approved",
    ]);
  });

  it("checks the ML target first, before any step that can approve (AUX-90)", () => {
    expect(EVALUATE_STEPS[0]).toBe("banned_ml_target");
  });

  it("keeps Talk available on every landscape contract", () => {
    const state = createAdaptiveStateVector({
      soundEnabled: true,
      vibrationEnabled: true,
      visualFeedbackEnabled: true,
      complexityLevel: 2,
    });
    const evaluation = evaluateCompiledPolicies(compiled, state);
    for (const landscape of Object.values(ADAPTIVE_LANDSCAPES)) {
      expect(landscape.allowedActions).toContain("communicate");
      expect(landscape.forbiddenActions).not.toContain("communicate");
      const contract = deriveUiContract({ childId: 1, state, landscape, evaluation });
      expect(contract.allowedActions).toContain("communicate");
      expect(contract.visibleModes).toContain("communicate");
    }
  });

  it("rejects a candidate that would hide Talk", () => {
    const decision = evaluate(
      policyCandidate("hide-talk", { hideTalk: true }),
      ctx(),
    );
    expect(decision.reason).toBe("communication_safety_violation");
    expect(decision.eligible).toBe(false);
    expect(decision.applied).toBe(false);
  });

  it("rejects choices below the caregiver floor", () => {
    const decision = evaluate(
      policyCandidate("support-high-executive-need", {
        type: "SET_MAX_SIMULTANEOUS_CHOICES",
        value: 1,
      }),
      ctx({ choiceLimitCap: 4 }),
    );
    expect(decision.reason).toBe("choice_limit_violation");
    expect(decision.fallbackAction).toBe("choice_floor_4");
  });

  it("allows Break under both halt flags", () => {
    const haltCtx = ctx({
      flags: {
        ...defaultInstructionalSafetyFlags(),
        pilotHalt: true,
        safetyCriticalHalt: true,
      },
    });
    const decision = evaluate(
      { source: "learner_support", actionId: "break_requested", payload: { source: "learn" } },
      haltCtx,
    );
    expect(decision.reason).toBe("learner_requested");
    expect(decision.eligible).toBe(true);
  });

  it("halts FOCUSED_LEARNING on PILOT_HALT and MINIMAL_OVERLOAD on SAFETY_CRITICAL_HALT", () => {
    const focused = evaluate(
      policyCandidate("default-focused-learning", {
        type: "SELECT_LANDSCAPE",
        landscape: "FOCUSED_LEARNING",
      }),
      ctx({ flags: { ...defaultInstructionalSafetyFlags(), pilotHalt: true } }),
    );
    expect(focused.reason).toBe("halt_active");

    const overload = evaluate(
      policyCandidate("safety-critical-overload", {
        type: "SELECT_LANDSCAPE",
        landscape: "MINIMAL_OVERLOAD",
      }),
      ctx({ flags: { ...defaultInstructionalSafetyFlags(), safetyCriticalHalt: true } }),
    );
    expect(overload.reason).toBe("safety_path_halted");
  });

  it("disables auto landscape while still allowing overload unless safety-critical halt", () => {
    const focused = evaluate(
      policyCandidate("default-focused-learning", {
        type: "SELECT_LANDSCAPE",
        landscape: "FOCUSED_LEARNING",
      }),
      ctx(),
    );
    expect(focused.reason).toBe("pilot_disabled");

    const overload = evaluate(
      policyCandidate("safety-critical-overload", {
        type: "SELECT_LANDSCAPE",
        landscape: "MINIMAL_OVERLOAD",
      }),
      ctx(),
    );
    expect(overload.reason).toBe("safety_critical_accommodation");
    expect(SAFETY_CRITICAL_ACTION_IDS).toContain("safety-critical-overload");
  });

  it("does not treat a spoofed safetyCritical field as a bypass", () => {
    const spoofed = {
      source: "adaptive_policy" as const,
      actionId: "default-focused-learning",
      payload: { type: "SELECT_LANDSCAPE", landscape: "FOCUSED_LEARNING" },
      safetyCritical: true,
    };
    const decision = evaluate(spoofed, ctx());
    expect(decision.reason).toBe("pilot_disabled");
  });

  it("rejects ML engagement targets", () => {
    const decision = evaluate(
      {
        source: "ml",
        actionId: "ml-engagement",
        strategyId: "visual_prompt",
        mlTargetLabel: "engagement",
        payload: {},
      },
      ctx(),
    );
    expect(decision.reason).toBe("banned_ml_target");
  });

  it("rejects ML targets that are not on the permitted list (deny by default)", () => {
    for (const mlTargetLabel of ["landscape_preference", undefined]) {
      const decision = evaluate(
        { source: "ml", actionId: "ml-landscape", strategyId: "visual_prompt", mlTargetLabel, payload: {} },
        ctx(),
      );
      expect(decision.reason).toBe("banned_ml_target");
      expect(decision.eligible).toBe(false);
    }
  });

  it("permitted and banned ML target lists never overlap", () => {
    const banned = new Set<string>(BANNED_INSTRUCTIONAL_ML_TARGETS);
    expect(PERMITTED_INSTRUCTIONAL_ML_TARGET_CLASSES.filter((label) => banned.has(label))).toEqual([]);
  });

  it("an ML candidate cannot borrow a learner-support, safety-critical or choice-floor approval", () => {
    const flagsOn = ctx({
      flags: { ...defaultInstructionalSafetyFlags(), autoLandscape: true },
      learnerOptIn: true,
    });
    for (const actionId of ["break_requested", "stop_requested", ...SAFETY_CRITICAL_ACTION_IDS, "support-high-executive-need"]) {
      const decision = evaluate(
        {
          source: "ml",
          actionId,
          mlTargetLabel: "observable_prompt_level",
          payload: { type: "SELECT_LANDSCAPE", landscape: "MINIMAL_OVERLOAD" },
        },
        flagsOn,
      );
      expect(decision.reason).not.toBe("learner_requested");
      expect(decision.reason).not.toBe("safety_critical_accommodation");
      expect(decision.reason).not.toBe("approved");
      expect(canAutoApply(decision)).toBe(false);
    }
  });

  it("the safety-critical halt stops a strategy-bearing ML candidate, even after review (Greptile P1)", () => {
    const halted = ctx({ flags: { ...defaultInstructionalSafetyFlags(), safetyCriticalHalt: true } });
    for (const actionId of SAFETY_CRITICAL_ACTION_IDS) {
      const decision = evaluate(
        {
          source: "ml",
          actionId,
          strategyId: "sensory_reduction", // approved in the registry, so only the halt can stop it
          mlTargetLabel: "observable_prompt_level",
          payload: { type: "SET_SENSORY_INTENSITY", channel: "audio", value: "low" },
        },
        halted,
      );
      expect(decision.reason, actionId).toBe("safety_path_halted");
      expect(decision.eligible).toBe(false);
      expect(canAutoApply(decision, true)).toBe(false);
    }
  });

  it("without the halt, the same ML candidate is only a review item, never auto-applied", () => {
    const decision = evaluate(
      {
        source: "ml",
        actionId: "safety-high-sensory-load",
        strategyId: "sensory_reduction",
        mlTargetLabel: "observable_prompt_level",
        payload: { type: "SET_SENSORY_INTENSITY", channel: "audio", value: "low" },
      },
      ctx(),
    );
    expect(decision.reason).not.toBe("safety_critical_accommodation");
    expect(decision.requiresHumanReview).toBe(true);
    expect(canAutoApply(decision)).toBe(false);
  });

  it("the same actionIds keep their deterministic approvals for non-ML sources", () => {
    expect(evaluate({ source: "learner_support", actionId: "break_requested", payload: {} }, ctx()).reason).toBe(
      "learner_requested",
    );
    expect(
      evaluate(policyCandidate("safety-high-sensory-load", { type: "SET_SENSORY_INTENSITY", channel: "audio", value: "low" }), ctx())
        .reason,
    ).toBe("safety_critical_accommodation");
  });

  it("canAutoApply never applies an ML decision without reviewer approval, even one evaluate() approved", () => {
    // Forged to the most permissive shape evaluate() could ever return, so this holds no matter
    // which branch or registry row produced it (AUX-90: advisory-only).
    const approvedMl: InstructionalSafetyDecision = {
      ...evaluate({ source: "ml", actionId: "ml-x", mlTargetLabel: "observable_prompt_level", payload: {} }, ctx()),
      eligible: true,
      requiresHumanReview: false,
      reason: "approved",
    };
    expect(canAutoApply(approvedMl)).toBe(false);
    expect(canAutoApply(approvedMl, true)).toBe(true);
    expect(canAutoApply({ ...approvedMl, eligible: false }, true)).toBe(false);
  });

  it("no ML candidate auto-applies under any flag, opt-in, strategy or actionId", () => {
    const actionIds = [
      "ml-unlisted-landscape",
      ...AUTO_LANDSCAPE_ACTION_IDS,
      ...AUTO_PROGRESSION_ACTION_IDS,
      ...CHOICE_FLOOR_ACTION_IDS,
      ...NON_INSTRUCTIONAL_DISPLAY_ACTION_IDS,
      ...SAFETY_CRITICAL_ACTION_IDS,
      ...learnerSupportActionSchema.options,
    ];
    let checked = 0;
    for (const bits of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]) {
      const flags = {
        autoLandscape: (bits & 1) !== 0,
        autoProgression: (bits & 2) !== 0,
        pilotHalt: (bits & 4) !== 0,
        safetyCriticalHalt: (bits & 8) !== 0,
      };
      for (const learnerOptIn of [false, true]) {
        for (const { strategyId } of STRATEGY_REGISTRY) {
          for (const actionId of actionIds) {
            for (const mlTargetLabel of PERMITTED_INSTRUCTIONAL_ML_TARGET_CLASSES) {
              const decision = evaluate(
                {
                  source: "ml",
                  actionId,
                  strategyId,
                  mlTargetLabel,
                  payload: { type: "SELECT_LANDSCAPE", landscape: "FOCUSED_LEARNING" },
                },
                ctx({ flags, learnerOptIn }),
              );
              expect(canAutoApply(decision)).toBe(false);
              // Under the safety-critical halt, a safety-critical ML candidate is not even
              // eligible, so reviewer approval cannot apply it either.
              if (flags.safetyCriticalHalt && (SAFETY_CRITICAL_ACTION_IDS as readonly string[]).includes(actionId)) {
                expect(decision.reason).toBe("safety_path_halted");
                expect(canAutoApply(decision, true)).toBe(false);
              }
              checked += 1;
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it("bans noncompliance and construct names in explanations", () => {
    expect(explanationContainsBannedLanguage("noncompliance")).toBe(true);
    expect(explanationContainsBannedLanguage("cognitiveProcessingSpeed")).toBe(true);
  });

  it("does not flag any approved explanation template as banned", () => {
    for (const template of INSTRUCTIONAL_EXPLANATION_TEMPLATES) {
      expect(explanationContainsBannedLanguage(template), template).toBe(false);
    }
  });

  it("maps v1 cognitiveProcessingSpeed snapshots to presentationPacePreset", () => {
    const migrated = migrateV1AdaptiveState({
      schemaVersion: 1,
      cognitiveProcessingSpeed: 0.5,
      communicationAccess: 0.3,
    }) as { presentationPacePreset: number; schemaVersion: number };
    expect(migrated.presentationPacePreset).toBe(0.5);
    expect(migrated.schemaVersion).toBe(2);
  });

  it("does not change presentationPacePreset from prompt latency", () => {
    const state = createAdaptiveStateVector({
      soundEnabled: true,
      vibrationEnabled: true,
      visualFeedbackEnabled: true,
      complexityLevel: 2,
    });
    const slow = reduceAdaptiveState(state, {
      eventId: "prompt-slow-0001",
      childId: 1,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "PROMPT_COMPLETED",
      payload: { correct: true, responseTimeMs: 40_000 },
    });
    const fast = reduceAdaptiveState(state, {
      eventId: "prompt-fast-0001",
      childId: 1,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "PROMPT_COMPLETED",
      payload: { correct: true, responseTimeMs: 1_000 },
    });
    expect(slow.presentationPacePreset).toBe(state.presentationPacePreset);
    expect(fast.presentationPacePreset).toBe(state.presentationPacePreset);
  });

  it("does not change interactionTolerance from GAME_COMPLETED correctness", () => {
    const state = createAdaptiveStateVector({
      soundEnabled: true,
      vibrationEnabled: true,
      visualFeedbackEnabled: true,
      complexityLevel: 2,
    });
    const correct = reduceAdaptiveState(state, {
      eventId: "game-correct-0001",
      childId: 1,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "GAME_COMPLETED",
      payload: { correct: true },
    });
    const incorrect = reduceAdaptiveState(state, {
      eventId: "game-incorrect-001",
      childId: 1,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "GAME_COMPLETED",
      payload: { correct: false },
    });
    expect(correct.interactionTolerance).toBe(state.interactionTolerance);
    expect(incorrect.interactionTolerance).toBe(state.interactionTolerance);
  });

  it("commit on a reject still persists applied false", async () => {
    const decision = evaluate(
      policyCandidate("default-focused-learning", {
        type: "SELECT_LANDSCAPE",
        landscape: "FOCUSED_LEARNING",
      }),
      ctx(),
    );
    const rows: unknown[] = [];
    const committed = await commit(decision, {
      childId: 1,
      storage: {
        insertInstructionalDecision: async (row) => {
          rows.push(row);
        },
      },
    });
    expect(committed.applied).toBe(false);
    expect(canAutoApply(decision)).toBe(false);
    expect(rows).toHaveLength(1);
  });

  it("evaluate p99 stays under 5ms for 1k candidates", () => {
    const candidate = policyCandidate("safety-critical-overload", {
      type: "SELECT_LANDSCAPE",
      landscape: "MINIMAL_OVERLOAD",
    });
    const context = ctx();
    const samples: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const start = performance.now();
      evaluate(candidate, context);
      samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    const p99 = samples[Math.floor(samples.length * 0.99)] ?? 0;
    expect(p99).toBeLessThan(5);
  });

  it("opt-in plus flags can still be learner_opt_out until registry is approved", () => {
    const decision = evaluate(
      policyCandidate("default-focused-learning", {
        type: "SELECT_LANDSCAPE",
        landscape: "FOCUSED_LEARNING",
      }),
      ctx({
        learnerOptIn: true,
        flags: { ...defaultInstructionalSafetyFlags(), autoLandscape: true },
      }),
    );
    expect(["not_approved", "insufficient_evidence", "unmapped_strategy"]).toContain(decision.reason);
  });

  it("pilot halt still blocks auto-landscape after opt-in, while opt-out siblings stay learner_opt_out", () => {
    const halted = evaluate(
      {
        source: "adaptive_policy",
        actionId: "default-focused-learning",
        strategyId: "task_analysis",
        payload: { type: "SELECT_LANDSCAPE", landscape: "FOCUSED_LEARNING" },
      },
      ctx({
        learnerOptIn: true,
        flags: { ...defaultInstructionalSafetyFlags(), autoLandscape: true, pilotHalt: true },
      }),
    );
    expect(halted.reason).toBe("halt_active");

    const optedOut = evaluate(
      {
        source: "adaptive_policy",
        actionId: "default-focused-learning",
        strategyId: "task_analysis",
        payload: { type: "SELECT_LANDSCAPE", landscape: "FOCUSED_LEARNING" },
      },
      ctx({
        learnerOptIn: false,
        flags: { ...defaultInstructionalSafetyFlags(), autoLandscape: true },
      }),
    );
    expect(optedOut.reason).toBe("learner_opt_out");
  });

  it("Learn ladder candidates are skippable display decisions, not auto-progression", () => {
    const decision = evaluate(
      {
        source: "instructional_ladder",
        actionId: "ladder-offer-hint",
        strategyId: "visual_prompt",
        payload: { step: "offer_hint", outcome: "declined" },
      },
      ctx(),
    );
    expect(decision.reason).not.toBe("pilot_disabled");
    expect(decision.applied).toBe(false);
    expect(decision.requiresHumanReview).toBe(true);
    expect(decision.eligible).toBe(true);
  });
});

describe("gated adaptive view", () => {
  it("falls back to ADAPTIVE_DEFAULT when auto landscape is off", () => {
    const state = createAdaptiveStateVector({
      soundEnabled: true,
      vibrationEnabled: true,
      visualFeedbackEnabled: true,
      complexityLevel: 3,
      recommendedComplexity: 3,
    });
    const evaluation = evaluateCompiledPolicies(compiled, {
      ...state,
      sessionDemand: 0.1,
    });
    const gated = resolveGatedAdaptiveView({
      childId: 1,
      state: { ...state, sessionDemand: 0.1 },
      evaluation,
      ctx: ctx(),
    });
    expect(gated.uiContract.landscape).toBe("ADAPTIVE_DEFAULT");
    expect(gated.uiContract.allowedActions).toContain("communicate");
    expect(gated.uiContract.visibleModes).toContain("communicate");
  });

  function landscapeDecisions() {
    const state = createAdaptiveStateVector({
      soundEnabled: true,
      vibrationEnabled: true,
      visualFeedbackEnabled: true,
    });
    const evaluation = evaluateCompiledPolicies(compiled, state);
    const rule = {
      ...evaluate(policyCandidate("default-structured-aac", { type: "SELECT_LANDSCAPE", landscape: "STRUCTURED_AAC" }), ctx()),
      applied: true,
    };
    const ml = {
      ...evaluate(
        {
          source: "ml",
          actionId: "ml-landscape",
          strategyId: "visual_prompt",
          mlTargetLabel: "observable_prompt_level",
          payload: { type: "SELECT_LANDSCAPE", landscape: "FOCUSED_LEARNING" },
        },
        ctx(),
      ),
      applied: true,
    };
    return { evaluation, rule, ml };
  }

  it("a deterministic decision keeps the landscape even when an ML decision is listed first (AUX-90)", () => {
    const { evaluation, rule, ml } = landscapeDecisions();
    const filtered = filterEvaluationByDecisions(evaluation, [ml, rule]);
    expect(filtered.resolvedActions.filter((action) => action.type === "SELECT_LANDSCAPE")).toEqual([
      { type: "SELECT_LANDSCAPE", landscape: "STRUCTURED_AAC" },
    ]);
  });

  it("an ML decision can only fill a target no deterministic decision claimed", () => {
    const { evaluation, ml } = landscapeDecisions();
    const filtered = filterEvaluationByDecisions(evaluation, [ml]);
    expect(filtered.resolvedActions).toEqual([{ type: "SELECT_LANDSCAPE", landscape: "FOCUSED_LEARNING" }]);
  });
});
