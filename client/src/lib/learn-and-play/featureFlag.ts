type LearnAndPlayUiEnv = {
  PROD?: boolean;
  VITE_ENABLE_LEARN_AND_PLAY?: string;
};

/** Vite compile-time flag. Production builds hide LAP unless VITE_ENABLE_LEARN_AND_PLAY is 1/true. */
export function isLearnAndPlayUiEnabled(env: LearnAndPlayUiEnv = import.meta.env): boolean {
  const raw = env.VITE_ENABLE_LEARN_AND_PLAY;
  const on = raw === "1" || raw === "true";
  const off = raw === "0" || raw === "false";
  if (env.PROD) return on;
  if (off) return false;
  return true;
}
