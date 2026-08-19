function parseFlag(value: string | undefined, defaultOn: boolean): boolean {
  const v = value?.trim().toLowerCase();
  if (v === "0" || v === "false" || v === "off") return false;
  if (v === "1" || v === "true" || v === "on") return true;
  return defaultOn;
}

export function isInstructionalAutoLandscapeEnabled(): boolean {
  return parseFlag(process.env.INSTRUCTIONAL_AUTO_LANDSCAPE, false);
}

export function isInstructionalAutoProgressionEnabled(): boolean {
  return parseFlag(process.env.INSTRUCTIONAL_AUTO_PROGRESSION, false);
}

export function isInstructionalPilotHaltEnabled(): boolean {
  return parseFlag(process.env.INSTRUCTIONAL_PILOT_HALT, false);
}

export function isInstructionalSafetyCriticalHaltEnabled(): boolean {
  return parseFlag(process.env.INSTRUCTIONAL_SAFETY_CRITICAL_HALT, false);
}

/** Leftover no-op so old playbooks do not 500 after the vector rename. */
export function isLatencyUpdatesCognitionEnabled(): boolean {
  return parseFlag(process.env.LATENCY_UPDATES_COGNITION, false);
}

export function readInstructionalSafetyFlags() {
  return {
    autoLandscape: isInstructionalAutoLandscapeEnabled(),
    autoProgression: isInstructionalAutoProgressionEnabled(),
    pilotHalt: isInstructionalPilotHaltEnabled(),
    safetyCriticalHalt: isInstructionalSafetyCriticalHaltEnabled(),
  };
}
