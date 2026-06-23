import { describe, expect, it } from "vitest";
import { ADAPTIVE_POLICY_SCHEMA_VERSION } from "./constants";
import {
  adaptivePolicyRuleSchema,
  compileAdaptivePolicies,
  evaluateCompiledPolicies,
  type AdaptivePolicyRule,
} from "./policies";
import { createAdaptiveStateVector } from "./reducer";

function baselineState() {
  return createAdaptiveStateVector({
    soundEnabled: true,
    vibrationEnabled: true,
    visualFeedbackEnabled: true,
    complexityLevel: 2,
    recommendedComplexity: 2,
    assessmentSupportLevel: 2,
    domainScores: {
      communication: 2,
      social: 2,
      adaptive: 2,
      play: 2,
    },
  });
}

describe("adaptive policies", () => {
  it("compiles rules in deterministic order", () => {
    const rules: AdaptivePolicyRule[] = [
      {
        id: "rule-b",
        schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
        priority: 200,
        domain: "support",
        stabilityClass: "normal",
        all: [{ path: "sessionDemand", operator: ">=", value: 0.1 }],
        action: { type: "SET_INTERACTION_DENSITY", value: "medium" },
        explanation: "IF sessionDemand >= 0.1 THEN use medium density.",
        reversible: true,
      },
      {
        id: "rule-a",
        schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
        priority: 200,
        domain: "support",
        stabilityClass: "normal",
        all: [{ path: "sessionDemand", operator: ">=", value: 0.1 }],
        action: { type: "SET_TRANSITION_GATING", value: true },
        explanation: "IF sessionDemand >= 0.1 THEN gate transitions.",
        reversible: true,
      },
    ];

    const compiled = compileAdaptivePolicies(rules);
    expect(compiled.rules.map((rule) => rule.id)).toEqual(["rule-a", "rule-b"]);
    expect(Object.isFrozen(compiled)).toBe(true);
    expect(Object.isFrozen(compiled.rules)).toBe(true);
  });

  it("records conflicts when multiple matched rules target the same output", () => {
    const compiled = compileAdaptivePolicies([
      {
        id: "focus-primary",
        schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
        priority: 300,
        domain: "stability",
        stabilityClass: "guarded",
        all: [{ path: "regulationStability", operator: "<", value: 0.5 }],
        action: { type: "SET_SINGLE_FOCUS", value: true },
        explanation: "IF regulation is low THEN focus the interface.",
        reversible: true,
      },
      {
        id: "focus-secondary",
        schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
        priority: 200,
        domain: "support",
        stabilityClass: "normal",
        all: [{ path: "regulationStability", operator: "<", value: 0.5 }],
        action: { type: "SET_SINGLE_FOCUS", value: false },
        explanation: "IF regulation is low THEN disable focus.",
        reversible: true,
      },
    ]);

    const state = {
      ...baselineState(),
      regulationStability: 0.3,
    };
    const evaluation = evaluateCompiledPolicies(compiled, state);

    expect(evaluation.resolvedActions).toEqual([{ type: "SET_SINGLE_FOCUS", value: true }]);
    expect(evaluation.trace.find((step) => step.ruleId === "focus-primary")?.reason).toBe("applied");
    expect(evaluation.trace.find((step) => step.ruleId === "focus-secondary")?.reason).toBe("conflict");
  });

  it("rejects cross-version policy definitions", () => {
    const parsed = adaptivePolicyRuleSchema.safeParse({
      id: "wrong-version",
      schemaVersion: 999,
      priority: 100,
      domain: "defaults",
      stabilityClass: "normal",
      all: [{ path: "sessionDemand", operator: ">=", value: 0.2 }],
      action: { type: "SET_INTERACTION_DENSITY", value: "medium" },
      explanation: "IF sessionDemand >= 0.2 THEN use medium density.",
      reversible: true,
    });

    expect(parsed.success).toBe(false);
  });
});
