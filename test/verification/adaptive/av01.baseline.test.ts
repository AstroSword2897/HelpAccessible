/**
 * AV-01 baseline initialisation and reconciliation (docs/verification/AV-01-adaptive-state.md §3.2–3.3).
 */
import { describe, expect, it } from "vitest";
import { createAdaptiveStateVector, reduceAdaptiveState } from "@shared/adaptive/reducer";
import {
  deriveAdaptiveStateFromBaseline,
  reconcileAdaptiveStateWithBaseline,
  type AdaptiveBaselineInput,
  type AdaptiveStateVector,
} from "@shared/adaptive/model";
import { migrateV1AdaptiveState } from "@shared/instructional-safety/compat/v1State";
import { referenceBaseline, referenceReconcile } from "./referenceBaseline";
import {
  DOMAINS,
  INVALID_BASELINES,
  STATES,
  V1_STATE,
  baselineGrid,
  differences,
  domainGrid,
  envelope,
  isDeepFrozen,
} from "./cases";

const FIELD_FOR: Record<(typeof DOMAINS)[number], keyof AdaptiveStateVector> = {
  communication: "communicationAccess",
  social: "regulationStability",
  adaptive: "executiveFunctionSupportNeed",
  play: "interactionTolerance",
};

/** ADP-2 §3.1: skills map to s / 3 (1 = "Limited / rarely" is low); the adaptive domain is a need, (4 − s) / 3. */
function expectedFor(domain: (typeof DOMAINS)[number], level: number): number {
  return domain === "adaptive" ? (4 - level) / 3 : level / 3;
}

describe("AV-01 BASE-REQ-01..05 each mapped domain at every level, and missing", () => {
  it.each(DOMAINS.flatMap((d) => [1, 2, 3, undefined].map((level) => [d, level] as const)))(
    "%s at %s maps to its ADP-2 value (missing: placeholder 0.5, marked unscored)",
    (domain, level) => {
      const input: AdaptiveBaselineInput = level == null ? { domainScores: {} } : { domainScores: { [domain]: level } };
      const out = deriveAdaptiveStateFromBaseline(input);
      const field = FIELD_FOR[domain];
      if (level == null) {
        expect(out[field]).toBe(0.5);
        expect(out.unscoredFields).toContain(field);
      } else {
        expect(out[field]).toBeCloseTo(expectedFor(domain, level), 12);
        expect(out.unscoredFields ?? []).not.toContain(field);
      }
    },
  );

  it("every combination of the four mapped domains (256) matches the reference", () => {
    for (const input of domainGrid()) expect(differences(deriveAdaptiveStateFromBaseline(input), referenceBaseline(input)), JSON.stringify(input)).toEqual([]);
  });

  it("BASE-REQ-09 physical and advanced scores do not change the state", () => {
    const plain = deriveAdaptiveStateFromBaseline({});
    for (const level of [1, 2, 3]) {
      expect(deriveAdaptiveStateFromBaseline({ domainScores: { physical: level, advanced: level } })).toEqual(plain);
    }
  });
});

describe("AV-01 BASE-REQ-06..09 complexity, support level and toggles", () => {
  it("every combination (512) matches the reference", () => {
    for (const input of baselineGrid()) expect(differences(deriveAdaptiveStateFromBaseline(input), referenceBaseline(input)), JSON.stringify(input)).toEqual([]);
  });

  it("an empty input uses the documented defaults", () => {
    const out = deriveAdaptiveStateFromBaseline({});
    expect(out.presentationPacePreset).toBeCloseTo(1 / 3, 12);
    expect(out.transitionReadiness).toBeCloseTo(1 / 3, 12); // supportLevel 4 - 1 = 3
    expect(out.supports.choiceLimitCap).toBe(2); // 5 - 3
    expect(out.sessionDemand).toBe(0.2);
    expect(out.sensoryLoad).toEqual({ sound: 0.2, visual: 0.25, haptic: 0.2 });
    expect(out.schemaVersion).toBe(2);
  });
});

describe("AV-01 BASE-REQ-10 invalid baseline input is refused", () => {
  it.each(INVALID_BASELINES.map((c) => [c.label, c.input] as const))("%s throws", (_label, input) => {
    expect(() => deriveAdaptiveStateFromBaseline(input as AdaptiveBaselineInput)).toThrow();
    expect(() => createAdaptiveStateVector(input as AdaptiveBaselineInput)).toThrow();
  });
});

describe("AV-01 BASE-REQ-11 determinism and freezing", () => {
  it("equal input gives equal output, and createAdaptiveStateVector freezes it", () => {
    for (const input of baselineGrid().slice(0, 64)) {
      expect(deriveAdaptiveStateFromBaseline(input)).toEqual(deriveAdaptiveStateFromBaseline(structuredClone(input)));
      expect(isDeepFrozen(createAdaptiveStateVector(input))).toBe(true);
    }
  });
});

/** Live states: the controlled states, plus one shaped by a run of real events. */
function liveStates(): Array<[string, AdaptiveStateVector]> {
  let shaped = createAdaptiveStateVector({ domainScores: { communication: 1, social: 3 } });
  for (const event of [
    envelope("SESSION_STARTED", {}),
    envelope("COMMUNICATION_SUCCEEDED", { modality: "aac", count: 5 }),
    envelope("PROMPT_STARTED", { promptKind: "lesson" }),
    envelope("SENSORY_OVERLOAD_DETECTED", { channel: "sound", intensity: 0.9 }),
  ]) shaped = reduceAdaptiveState(shaped, event);
  return [...Object.entries(STATES), ["after a session with overload", shaped]];
}

const RECONCILE_INPUTS: AdaptiveBaselineInput[] = [
  {},
  { complexityLevel: 3, assessmentSupportLevel: 1, domainScores: { communication: 3, adaptive: 1, play: 2, social: 1 } },
  { soundEnabled: false, vibrationEnabled: false, visualFeedbackEnabled: false, recommendedComplexity: 2 },
];

describe("AV-01 REC-REQ-01..05 reconciliation", () => {
  it.each(liveStates())("from %s, every baseline input matches the reference and keeps the live fields", (_name, live) => {
    for (const input of RECONCILE_INPUTS) {
      const liveBefore = structuredClone(live);
      const out = reconcileAdaptiveStateWithBaseline(live, input);
      expect(differences(out, referenceReconcile(live, input)), JSON.stringify(input)).toEqual([]);
      // REC-REQ-01: kept exactly.
      expect(out.sessionDemand).toBe(live.sessionDemand);
      expect(out.regulationStability).toBe(live.regulationStability);
      expect(out.interactionTolerance).toBe(live.interactionTolerance);
      // REC-REQ-03: never lowers live sensory load.
      for (const ch of ["sound", "visual", "haptic"] as const) expect(out.sensoryLoad[ch]).toBeGreaterThanOrEqual(live.sensoryLoad[ch]);
      // REC-REQ-05
      expect(reconcileAdaptiveStateWithBaseline(live, input)).toEqual(out);
      expect(live).toEqual(liveBefore);
    }
  });

  it("a stored v1 state is migrated by the caller first (shared/adaptive/snapshots.ts); reconcile alone refuses it", () => {
    expect(() => reconcileAdaptiveStateWithBaseline(V1_STATE as AdaptiveStateVector, {})).toThrow();
    const migrated = migrateV1AdaptiveState(V1_STATE) as AdaptiveStateVector;
    expect(differences(reconcileAdaptiveStateWithBaseline(migrated, {}), referenceReconcile(migrated, {}))).toEqual([]);
  });
});
