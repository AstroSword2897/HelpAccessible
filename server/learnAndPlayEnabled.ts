import { isFeatureEnabled } from "@shared/featureRegistry";

/**
 * Learn & Play is off in production unless explicitly enabled.
 * Dev/test stay on unless ENABLE_LEARN_AND_PLAY=0. An invalid value is off (S3-1).
 */
export function isLearnAndPlayEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return isFeatureEnabled("learnAndPlay", env, "server");
}
