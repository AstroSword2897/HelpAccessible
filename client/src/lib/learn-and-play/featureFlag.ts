import { isFeatureEnabled } from "@shared/featureRegistry";

type LearnAndPlayUiEnv = {
  PROD?: boolean;
  VITE_ENABLE_LEARN_AND_PLAY?: string;
};

/**
 * Vite compile-time flag. Every build hides LAP unless VITE_ENABLE_LEARN_AND_PLAY is 1/true (PLAY-OFF-1).
 * Rules live in shared/featureRegistry.ts (S3-1): an invalid value is off everywhere.
 */
export function isLearnAndPlayUiEnabled(env: LearnAndPlayUiEnv = import.meta.env): boolean {
  return isFeatureEnabled("learnAndPlay", env, "client");
}
