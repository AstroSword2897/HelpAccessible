/**
 * Snapshot load mapper for adaptive state schema v1 → v2.
 * This is the only production file allowed to mention legacy construct names.
 */
export function migrateV1AdaptiveState(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const state = { ...(raw as Record<string, unknown>) };

  if ("cognitiveProcessingSpeed" in state && state.presentationPacePreset == null) {
    state.presentationPacePreset = state.cognitiveProcessingSpeed;
    delete state.cognitiveProcessingSpeed;
  }

  if (state.schemaVersion === 1) {
    state.schemaVersion = 2;
  }

  return state;
}

export function migrateV1DerivedMetrics(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const metrics = { ...(raw as Record<string, unknown>) };
  if ("cognitiveLoadScore" in metrics && metrics.sessionLoadScore == null) {
    metrics.sessionLoadScore = metrics.cognitiveLoadScore;
    delete metrics.cognitiveLoadScore;
  }
  return metrics;
}
