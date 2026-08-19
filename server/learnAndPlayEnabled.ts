/**
 * Learn & Play is off in production unless explicitly enabled.
 * Dev/test stay on unless ENABLE_LEARN_AND_PLAY=0.
 */
export function isLearnAndPlayEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = env.ENABLE_LEARN_AND_PLAY?.trim().toLowerCase();
  const explicitOn = raw === "1" || raw === "true" || raw === "yes";
  const explicitOff = raw === "0" || raw === "false" || raw === "no";
  if (env.NODE_ENV === "production") return explicitOn;
  if (explicitOff) return false;
  return true;
}
