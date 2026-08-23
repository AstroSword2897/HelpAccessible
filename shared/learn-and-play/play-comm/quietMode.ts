import { SafetyPolicyViolation } from "./errors";

export const QUIET_MODE_REVERSIBLE_ALLOWLIST = [
  "reduce_visual_density",
  "enable_reduced_motion",
  "lower_audio_intensity",
  "increase_wait_time",
  "increase_touch_target_size",
  "restore_baseline",
] as const;

export type QuietModeReversibleAction = (typeof QUIET_MODE_REVERSIBLE_ALLOWLIST)[number];

export interface QuietModeDelta {
  visualDensity: "reduced";
  animationsEnabled: false;
  nonessentialAudio: "muted";
  touchTargetScale: 1.25;
  symbolSetSize: "top12";
  foregroundFunctionalSupport: true;
  /** Hard requirement — always true when applying Quiet Mode. */
  moreWordsPathVisible: true;
  baselineSnapshotId: string;
}

/** Snapshot of UI params before Quiet Mode so restore is exact. */
export interface QuietModeBaselineSnapshot {
  id: string;
  visualDensity: "default" | "reduced";
  animationsEnabled: boolean;
  nonessentialAudio: "on" | "muted";
  touchTargetScale: number;
  symbolSetSize: "full" | "top12";
  foregroundFunctionalSupport: boolean;
  moreWordsPathVisible: boolean;
  capturedAt: string;
}

export function isQuietModeReversibleAction(action: string): action is QuietModeReversibleAction {
  return (QUIET_MODE_REVERSIBLE_ALLOWLIST as readonly string[]).includes(action);
}

export function assertQuietModeReversibleAction(action: string): QuietModeReversibleAction {
  if (!isQuietModeReversibleAction(action)) {
    throw new SafetyPolicyViolation(
      `Blocked: '${action}' is not in the reversible allowlist. ` +
        `All non-reversible changes require caregiver review via the review queue.`,
    );
  }
  return action;
}

/**
 * Build an applied Quiet Mode delta. `moreWordsPathVisible` is forced true —
 * Quiet Mode must never remove the path to full vocabulary.
 * Does not emit adaptive events (never SENSORY_OVERLOAD_DETECTED).
 */
export function applyQuietMode(baselineSnapshotId: string): QuietModeDelta {
  return {
    visualDensity: "reduced",
    animationsEnabled: false,
    nonessentialAudio: "muted",
    touchTargetScale: 1.25,
    symbolSetSize: "top12",
    foregroundFunctionalSupport: true,
    moreWordsPathVisible: true,
    baselineSnapshotId,
  };
}

/**
 * Apply a single allowlisted reversible action. `restore_baseline` returns null
 * (caller should call `restoreQuietMode`). Other actions return a Quiet Mode delta.
 */
export function applyQuietModeAction(
  action: string,
  baselineSnapshotId: string,
): QuietModeDelta | null {
  const allowed = assertQuietModeReversibleAction(action);
  if (allowed === "restore_baseline") return null;
  const delta = applyQuietMode(baselineSnapshotId);
  if (!delta.moreWordsPathVisible) {
    throw new SafetyPolicyViolation(
      "Quiet Mode must keep moreWordsPathVisible=true (route to full vocabulary).",
    );
  }
  return delta;
}

/** Exact restore from a captured baseline snapshot. */
export function restoreQuietMode(baseline: QuietModeBaselineSnapshot): QuietModeBaselineSnapshot {
  return {
    id: baseline.id,
    visualDensity: baseline.visualDensity,
    animationsEnabled: baseline.animationsEnabled,
    nonessentialAudio: baseline.nonessentialAudio,
    touchTargetScale: baseline.touchTargetScale,
    symbolSetSize: baseline.symbolSetSize,
    foregroundFunctionalSupport: baseline.foregroundFunctionalSupport,
    moreWordsPathVisible: baseline.moreWordsPathVisible,
    capturedAt: baseline.capturedAt,
  };
}

/** CSS custom properties for the play shell when Quiet Mode is active. */
export function quietModeCssVars(delta: QuietModeDelta): Record<string, string> {
  return {
    "--touch-min": `${Math.round(64 * delta.touchTargetScale)}px`,
    "--touch-support": `${Math.round(72 * delta.touchTargetScale)}px`,
    "--motion-duration": delta.animationsEnabled ? "150ms" : "0ms",
    "--play-comm-symbol-set": delta.symbolSetSize,
  };
}

export function captureDefaultQuietBaseline(id: string, capturedAt = new Date().toISOString()): QuietModeBaselineSnapshot {
  return {
    id,
    visualDensity: "default",
    animationsEnabled: true,
    nonessentialAudio: "on",
    touchTargetScale: 1,
    symbolSetSize: "full",
    foregroundFunctionalSupport: false,
    moreWordsPathVisible: true,
    capturedAt,
  };
}
