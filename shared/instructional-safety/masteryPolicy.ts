import type { SkillPhase } from "@shared/behavior/journey/types";

export const instructionalDisplayStatusSchema = [
  "practicing",
  "approaching_mastery",
  "demonstrated_in_this_context",
  "generalized",
] as const;
export type InstructionalDisplayStatus = (typeof instructionalDisplayStatusSchema)[number];

export function displayStatusFromPhase(
  phase: SkillPhase,
  args: { generalizationTrialCount: number; generalizationApproved: boolean },
): InstructionalDisplayStatus {
  switch (phase) {
    case "acquisition":
      return "practicing";
    case "fluency":
      return "approaching_mastery";
    case "mastery":
      return "demonstrated_in_this_context";
    case "generalization":
    case "maintenance":
      if (args.generalizationTrialCount >= 2 && args.generalizationApproved) {
        return "generalized";
      }
      return "demonstrated_in_this_context";
  }
}

export function proposeTransition(args: {
  currentPhase: SkillPhase;
  proposedPhase: SkillPhase;
}): {
  actionId: "proposeTransition";
  requiresHumanReview: true;
  writesSkillTarget: false;
  currentPhase: SkillPhase;
  proposedPhase: SkillPhase;
} {
  return {
    actionId: "proposeTransition",
    requiresHumanReview: true,
    writesSkillTarget: false,
    currentPhase: args.currentPhase,
    proposedPhase: args.proposedPhase,
  };
}
