export const ADAPTIVE_STATE_SCHEMA_VERSION = 2 as const;
export const ADAPTIVE_EVENT_SCHEMA_VERSION = 1 as const;
export const ADAPTIVE_POLICY_SCHEMA_VERSION = 1 as const;
export const ADAPTIVE_LANDSCAPE_SCHEMA_VERSION = 1 as const;
export const ADAPTIVE_UI_CONTRACT_SCHEMA_VERSION = 2 as const;

export const ADAPTIVE_VECTOR_MIN = 0;
export const ADAPTIVE_VECTOR_MAX = 1;
export const ADAPTIVE_MIN_SEQUENCE = 0;
export const ADAPTIVE_MAX_SIMULTANEOUS_CHOICES = 4;
export const ADAPTIVE_MIN_SIMULTANEOUS_CHOICES = 1;

export const ADAPTIVE_THRESHOLDS = Object.freeze({
  communicationCritical: 0.2,
  regulationCritical: 0.2,
  regulationLow: 0.35,
  sensoryHigh: 0.7,
  sensoryCritical: 0.85,
  processingSlow: 0.3,
  executiveSupportHigh: 0.8,
  interactionLow: 0.4,
  transitionLow: 0.4,
  sessionDemandHigh: 0.7,
  sessionDemandLow: 0.3,
}) satisfies Record<string, number>;

export const ADAPTIVE_POLICY_PRIORITY = Object.freeze({
  safety: 400,
  stability: 300,
  support: 200,
  defaults: 100,
}) satisfies Record<string, number>;
