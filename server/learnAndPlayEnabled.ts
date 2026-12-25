import { isFeatureEnabled } from "@shared/featureRegistry";

/**
 * Learn & Play is off in production unless explicitly enabled.
 * Off in dev/test too unless ENABLE_LEARN_AND_PLAY=1 (PLAY-OFF-1). An invalid value is off (S3-1).
 */
export function isLearnAndPlayEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return isFeatureEnabled("learnAndPlay", env, "server");
}
