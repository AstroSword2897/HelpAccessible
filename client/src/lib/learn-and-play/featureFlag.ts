/** Vite compile-time flag. Production builds hide LAP unless VITE_ENABLE_LEARN_AND_PLAY is 1/true. */
export function isLearnAndPlayUiEnabled(): boolean {
  const raw = import.meta.env.VITE_ENABLE_LEARN_AND_PLAY;
  const on = raw === "1" || raw === "true";
  const off = raw === "0" || raw === "false";
  if (import.meta.env.PROD) return on;
  if (off) return false;
  return true;
}
