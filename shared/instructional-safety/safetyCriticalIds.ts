/** Frozen allowlist. Adding a bypass requires editing this file and a test. */
export const SAFETY_CRITICAL_ACTION_IDS = [
  "safety-critical-overload",
  "safety-high-sensory-load",
  "heuristic-minimal-overload",
] as const;

export type SafetyCriticalActionId = (typeof SAFETY_CRITICAL_ACTION_IDS)[number];

export function isSafetyCriticalActionId(actionId: string): boolean {
  return (SAFETY_CRITICAL_ACTION_IDS as readonly string[]).includes(actionId);
}
