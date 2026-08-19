import type { AdaptivePolicyAction } from "@shared/adaptive/policies";
import type { DerivedUiContract } from "@shared/adaptive/uiContract";

export type InstructionalSafetyFlags = {
  autoLandscape: boolean;
  autoProgression: boolean;
  pilotHalt: boolean;
  safetyCriticalHalt: boolean;
};

export type InstructionalSafetyContext = {
  childId: number;
  flags: InstructionalSafetyFlags;
  choiceLimitCap: number;
  /** Per-child pilot opt-in. Default false until a row exists. */
  learnerOptIn: boolean;
  currentContract?: DerivedUiContract;
  proposedActions?: AdaptivePolicyAction[];
};
