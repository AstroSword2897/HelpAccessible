import type { Inference } from "../analytics/types";
import type { LearnerProfile, ProgressionGate, SkillState, SkillStateMap } from "./types";

export function evaluateProgressionGates(input: {
  skillState: SkillState;
  inferences: Inference[];
  profile: LearnerProfile | null;
}): ProgressionGate[] {
  const { skillState, inferences, profile } = input;
  const gates: ProgressionGate[] = [];

  const accuracyStable =
    skillState.accuracyLast5Sessions != null && skillState.accuracyLast5Sessions >= 0.7;

  gates.push({
    gateId: "GATE_ACCURACY_STABLE",
    passed: accuracyStable,
    blockedBy: accuracyStable ? [] : ["Accuracy over last 5 sessions is below 70%"],
    requiredFor: "fluency programming",
  });

  const promptReduced = skillState.consecutivePartialSessions > 0 || skillState.promptDependencyLevel !== "full";
  const lastThreeFull =
    skillState.consecutivePartialSessions === 0 && skillState.promptDependencyLevel === "full";

  gates.push({
    gateId: "GATE_PROMPT_REDUCED",
    passed: promptReduced && !lastThreeFull,
    blockedBy:
      lastThreeFull || skillState.promptDependencyLevel === "full"
        ? ["Last sessions still use full prompt level"]
        : [],
    requiredFor: "independence probe",
  });

  const unsafe = inferences.some((i) => i.priority <= 1);
  gates.push({
    gateId: "GATE_BEHAVIOR_SAFE",
    passed: !unsafe,
    blockedBy: unsafe ? ["Priority safety inference active in current window"] : [],
    requiredFor: "generalization probes",
  });

  const reinforcerValid = (profile?.reinforcerCategories.length ?? 0) >= 2;
  gates.push({
    gateId: "GATE_REINFORCER_VALID",
    passed: reinforcerValid,
    blockedBy: reinforcerValid ? [] : ["Fewer than 2 reinforcer categories in learner profile"],
    requiredFor: "fluency programming",
  });

  return gates;
}

export function evaluateAllProgressionGates(
  skillStateMap: SkillStateMap,
  inferences: Inference[],
  profile: LearnerProfile | null,
): ProgressionGate[] {
  const byId = new Map<string, ProgressionGate>();
  for (const state of Array.from(skillStateMap.values())) {
    for (const gate of evaluateProgressionGates({ skillState: state, inferences, profile })) {
      const existing = byId.get(gate.gateId);
      if (!existing || (existing.passed && !gate.passed)) {
        byId.set(gate.gateId, gate);
      } else if (!existing.passed && !gate.passed) {
        byId.set(gate.gateId, {
          ...gate,
          blockedBy: Array.from(new Set([...existing.blockedBy, ...gate.blockedBy])),
        });
      }
    }
  }
  return Array.from(byId.values());
}
