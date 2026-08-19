export const BANNED_INSTRUCTIONAL_ML_TARGETS = [
  "engagement",
  "anxiety",
  "motivation",
  "cognitive_load",
  "frustration",
  "attention",
  "cognitive_ability",
  "intent",
  "noncompliance",
  "stimming",
  "internal_state",
] as const;

export const PERMITTED_INSTRUCTIONAL_ML_TARGET_CLASSES = [
  "observable_independent_accuracy",
  "observable_prompt_level",
  "observable_self_latency_change",
] as const;

export type BannedInstructionalMlTarget = (typeof BANNED_INSTRUCTIONAL_ML_TARGETS)[number];
export type PermittedInstructionalMlTargetClass =
  (typeof PERMITTED_INSTRUCTIONAL_ML_TARGET_CLASSES)[number];

export function isBannedInstructionalMlTarget(label: string | undefined): boolean {
  if (label == null || label === "") return true;
  return (BANNED_INSTRUCTIONAL_ML_TARGETS as readonly string[]).includes(label);
}

export function isPermittedInstructionalMlTargetClass(label: string | undefined): boolean {
  if (label == null) return false;
  return (PERMITTED_INSTRUCTIONAL_ML_TARGET_CLASSES as readonly string[]).includes(label);
}
