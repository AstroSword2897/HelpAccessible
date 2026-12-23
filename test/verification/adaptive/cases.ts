/**
 * AV-01 case registry (docs/verification/AV-01-adaptive-state.md §2.3): controlled states, every event type with its
 * payload variants, and invalid inputs. Shared by the av01.*.test.ts files and scripts/verification/av01-matrix.ts.
 */
import type { AdaptiveEventEnvelope } from "@shared/adaptive/events";
import type { AdaptiveBaselineInput, AdaptiveStateVector } from "@shared/adaptive/model";

export const TOLERANCE = 1e-9;

function uniform(v: number): AdaptiveStateVector {
  return {
    schemaVersion: 2,
    communicationAccess: v,
    regulationStability: v,
    sensoryLoad: { sound: v, visual: v, haptic: v },
    presentationPacePreset: v,
    executiveFunctionSupportNeed: v,
    interactionTolerance: v,
    transitionReadiness: v,
    sessionDemand: v,
    supports: { audioEnabled: true, vibrationEnabled: true, visualFeedbackEnabled: true, choiceLimitCap: 3 },
  };
}

/** The owner's ADP-001 state (initiative §2.1); fields the owner did not give are 0.5. */
export const ADP_001_STATE: AdaptiveStateVector = {
  ...uniform(0.5),
  communicationAccess: 0.4,
  regulationStability: 0.5,
  sensoryLoad: { sound: 0.3, visual: 0.4, haptic: 0.2 },
};

export const STATES: Record<string, AdaptiveStateVector> = {
  "mid (ADP-001)": ADP_001_STATE,
  "near 0 (0.01)": uniform(0.01),
  "near 1 (0.99)": uniform(0.99),
  "exactly 0": { ...uniform(0), supports: { audioEnabled: false, vibrationEnabled: false, visualFeedbackEnabled: false, choiceLimitCap: 1 } },
  "exactly 1": { ...uniform(1), supports: { audioEnabled: true, vibrationEnabled: true, visualFeedbackEnabled: true, choiceLimitCap: 4 } },
};

let seq = 0;
export function envelope<T extends AdaptiveEventEnvelope["eventType"]>(
  eventType: T,
  payload: Extract<AdaptiveEventEnvelope, { eventType: T }>["payload"],
): AdaptiveEventEnvelope {
  seq += 1;
  return { eventId: `av01-evt-${String(seq).padStart(4, "0")}`, childId: 1, schemaVersion: 1, origin: "system", eventType, payload } as AdaptiveEventEnvelope;
}

export type EventCase = { label: string; event: AdaptiveEventEnvelope };

/** Every event type (16), each with its payload variants. */
export const EVENT_CASES: Record<AdaptiveEventEnvelope["eventType"], EventCase[]> = {
  BASELINE_INITIALIZED: [{ label: "{}", event: envelope("BASELINE_INITIALIZED", {}) }],
  SESSION_STARTED: [{ label: "{}", event: envelope("SESSION_STARTED", {}) }],
  COMMUNICATION_SUCCEEDED: [
    { label: "aac, no count", event: envelope("COMMUNICATION_SUCCEEDED", { modality: "aac" }) },
    { label: "aac, count 1", event: envelope("COMMUNICATION_SUCCEEDED", { modality: "aac", count: 1 }) },
    { label: "voice, count 3", event: envelope("COMMUNICATION_SUCCEEDED", { modality: "voice", count: 3 }) },
    { label: "aac, count 20", event: envelope("COMMUNICATION_SUCCEEDED", { modality: "aac", count: 20 }) },
    { label: "aac, count 50", event: envelope("COMMUNICATION_SUCCEEDED", { modality: "aac", count: 50 }) },
  ],
  VOICE_PLAYBACK_REQUESTED: [
    { label: "browser", event: envelope("VOICE_PLAYBACK_REQUESTED", { provider: "browser" }) },
    { label: "server", event: envelope("VOICE_PLAYBACK_REQUESTED", { provider: "server" }) },
  ],
  PROMPT_STARTED: [
    { label: "lesson", event: envelope("PROMPT_STARTED", { promptKind: "lesson" }) },
    { label: "assessment", event: envelope("PROMPT_STARTED", { promptKind: "assessment" }) },
  ],
  PROMPT_COMPLETED: [
    { label: "correct", event: envelope("PROMPT_COMPLETED", { correct: true, responseTimeMs: 1200 }) },
    { label: "incorrect", event: envelope("PROMPT_COMPLETED", { correct: false, responseTimeMs: 300_000 }) },
  ],
  GAME_STARTED: [{ label: "{}", event: envelope("GAME_STARTED", {}) }],
  GAME_COMPLETED: [
    { label: "correct", event: envelope("GAME_COMPLETED", { correct: true }) },
    { label: "incorrect, 0 ms", event: envelope("GAME_COMPLETED", { correct: false, responseTimeMs: 0 }) },
  ],
  MODE_SWITCH_REQUESTED: (["communicate", "prompts", "games"] as const).map((mode) => ({
    label: mode,
    event: envelope("MODE_SWITCH_REQUESTED", { mode }),
  })),
  REGULATION_ENTER_REQUESTED: [{ label: "{}", event: envelope("REGULATION_ENTER_REQUESTED", {}) }],
  REGULATION_EXIT_REQUESTED: [{ label: "{}", event: envelope("REGULATION_EXIT_REQUESTED", {}) }],
  BREAK_REQUESTED: (["talk", "learn", "play", "routine"] as const).map((source) => ({
    label: source,
    event: envelope("BREAK_REQUESTED", { source }),
  })),
  STOP_REQUESTED: (["talk", "learn", "play", "routine"] as const).map((source) => ({
    label: source,
    event: envelope("STOP_REQUESTED", { source }),
  })),
  SENSORY_OVERLOAD_DETECTED: (["sound", "visual", "haptic"] as const).flatMap((channel) =>
    [0, 0.5, 1].map((intensity) => ({
      label: `${channel} ${intensity}`,
      event: envelope("SENSORY_OVERLOAD_DETECTED", { channel, intensity }),
    })),
  ),
  STABILITY_SIGNAL_RECORDED: [
    { label: "nothing given", event: envelope("STABILITY_SIGNAL_RECORDED", {}) },
    { label: "regulation 0.7", event: envelope("STABILITY_SIGNAL_RECORDED", { regulationStability: 0.7 }) },
    { label: "transition 0.1", event: envelope("STABILITY_SIGNAL_RECORDED", { transitionReadiness: 0.1 }) },
    { label: "tolerance 0.9", event: envelope("STABILITY_SIGNAL_RECORDED", { interactionTolerance: 0.9 }) },
    { label: "all three, 0 and 1", event: envelope("STABILITY_SIGNAL_RECORDED", { regulationStability: 0, transitionReadiness: 1, interactionTolerance: 0 }) },
  ],
  BASELINE_RECONCILED: [{ label: "{}", event: envelope("BASELINE_RECONCILED", {}) }],
};

const base = { eventId: "av01-bad-0001", childId: 1, schemaVersion: 1, origin: "system" };

/** ADP-REQ-21: at least one refused event per type, plus envelope faults. Each must throw. */
export const INVALID_EVENTS: Array<{ label: string; event: unknown }> = [
  { label: "BASELINE_INITIALIZED with event schemaVersion 2", event: { ...base, schemaVersion: 2, eventType: "BASELINE_INITIALIZED", payload: {} } },
  { label: "SESSION_STARTED with childId 0", event: { ...base, childId: 0, eventType: "SESSION_STARTED", payload: {} } },
  { label: "COMMUNICATION_SUCCEEDED count 0", event: { ...base, eventType: "COMMUNICATION_SUCCEEDED", payload: { modality: "aac", count: 0 } } },
  { label: "COMMUNICATION_SUCCEEDED count 51", event: { ...base, eventType: "COMMUNICATION_SUCCEEDED", payload: { modality: "aac", count: 51 } } },
  { label: "COMMUNICATION_SUCCEEDED count 2.5", event: { ...base, eventType: "COMMUNICATION_SUCCEEDED", payload: { modality: "aac", count: 2.5 } } },
  { label: "COMMUNICATION_SUCCEEDED modality sign", event: { ...base, eventType: "COMMUNICATION_SUCCEEDED", payload: { modality: "sign" } } },
  { label: "VOICE_PLAYBACK_REQUESTED provider cloud", event: { ...base, eventType: "VOICE_PLAYBACK_REQUESTED", payload: { provider: "cloud" } } },
  { label: "PROMPT_STARTED promptKind quiz", event: { ...base, eventType: "PROMPT_STARTED", payload: { promptKind: "quiz" } } },
  { label: "PROMPT_COMPLETED without responseTimeMs", event: { ...base, eventType: "PROMPT_COMPLETED", payload: { correct: true } } },
  { label: "PROMPT_COMPLETED responseTimeMs 300001", event: { ...base, eventType: "PROMPT_COMPLETED", payload: { correct: true, responseTimeMs: 300_001 } } },
  { label: "PROMPT_COMPLETED correct \"yes\"", event: { ...base, eventType: "PROMPT_COMPLETED", payload: { correct: "yes", responseTimeMs: 10 } } },
  { label: "GAME_STARTED eventId too short", event: { ...base, eventId: "abc", eventType: "GAME_STARTED", payload: {} } },
  { label: "GAME_COMPLETED without correct", event: { ...base, eventType: "GAME_COMPLETED", payload: {} } },
  { label: "MODE_SWITCH_REQUESTED mode routines", event: { ...base, eventType: "MODE_SWITCH_REQUESTED", payload: { mode: "routines" } } },
  { label: "REGULATION_ENTER_REQUESTED origin child", event: { ...base, origin: "child", eventType: "REGULATION_ENTER_REQUESTED", payload: {} } },
  { label: "REGULATION_EXIT_REQUESTED without payload", event: { ...base, eventType: "REGULATION_EXIT_REQUESTED" } },
  { label: "BREAK_REQUESTED source home", event: { ...base, eventType: "BREAK_REQUESTED", payload: { source: "home" } } },
  { label: "STOP_REQUESTED without source", event: { ...base, eventType: "STOP_REQUESTED", payload: {} } },
  { label: "SENSORY_OVERLOAD_DETECTED intensity 1.2", event: { ...base, eventType: "SENSORY_OVERLOAD_DETECTED", payload: { channel: "sound", intensity: 1.2 } } },
  { label: "SENSORY_OVERLOAD_DETECTED intensity -0.1", event: { ...base, eventType: "SENSORY_OVERLOAD_DETECTED", payload: { channel: "sound", intensity: -0.1 } } },
  { label: "SENSORY_OVERLOAD_DETECTED intensity NaN", event: { ...base, eventType: "SENSORY_OVERLOAD_DETECTED", payload: { channel: "visual", intensity: Number.NaN } } },
  { label: "SENSORY_OVERLOAD_DETECTED channel smell", event: { ...base, eventType: "SENSORY_OVERLOAD_DETECTED", payload: { channel: "smell", intensity: 0.5 } } },
  { label: "STABILITY_SIGNAL_RECORDED regulation 1.5", event: { ...base, eventType: "STABILITY_SIGNAL_RECORDED", payload: { regulationStability: 1.5 } } },
  { label: "BASELINE_RECONCILED childId -3", event: { ...base, childId: -3, eventType: "BASELINE_RECONCILED", payload: {} } },
  { label: "unknown event type LEVEL_UP", event: { ...base, eventType: "LEVEL_UP", payload: {} } },
];

const mid = ADP_001_STATE;
/** ADP-REQ-22: refused input states. Each must throw. */
export const INVALID_STATES: Array<{ label: string; state: unknown }> = [
  { label: "communicationAccess 1.2", state: { ...mid, communicationAccess: 1.2 } },
  { label: "sessionDemand -0.1", state: { ...mid, sessionDemand: -0.1 } },
  { label: "regulationStability NaN", state: { ...mid, regulationStability: Number.NaN } },
  { label: "sensoryLoad.sound 2", state: { ...mid, sensoryLoad: { ...mid.sensoryLoad, sound: 2 } } },
  { label: "sessionDemand missing", state: (({ sessionDemand: _omit, ...rest }) => rest)(mid) },
  { label: "choiceLimitCap 5", state: { ...mid, supports: { ...mid.supports, choiceLimitCap: 5 } } },
  { label: "choiceLimitCap 0", state: { ...mid, supports: { ...mid.supports, choiceLimitCap: 0 } } },
  { label: "schemaVersion 3", state: { ...mid, schemaVersion: 3 } },
];

/** ADP-REQ-25: a stored v1 state. */
export const V1_STATE: unknown = (({ presentationPacePreset: _omit, ...rest }) => ({ ...rest, schemaVersion: 1, cognitiveProcessingSpeed: 0.6 }))(mid);

/** BASE-REQ: baseline inputs that must be refused (BASE-REQ-10). */
export const INVALID_BASELINES: Array<{ label: string; input: unknown }> = [
  { label: "communication score 0", input: { domainScores: { communication: 0 } } },
  { label: "social score 4", input: { domainScores: { social: 4 } } },
  { label: "adaptive score 1.5", input: { domainScores: { adaptive: 1.5 } } },
  { label: "play score \"2\"", input: { domainScores: { play: "2" } } },
  { label: "complexityLevel 0", input: { complexityLevel: 0 } },
  { label: "complexityLevel 4", input: { complexityLevel: 4 } },
  { label: "recommendedComplexity 1.5", input: { recommendedComplexity: 1.5 } },
  { label: "assessmentSupportLevel 0", input: { assessmentSupportLevel: 0 } },
  { label: "assessmentSupportLevel 4", input: { assessmentSupportLevel: 4 } },
  { label: "soundEnabled \"yes\"", input: { soundEnabled: "yes" } },
];

export const DOMAINS = ["communication", "social", "adaptive", "play"] as const;

/** Every combination of complexity, recommended complexity, support level and the three toggles (4·4·4·8 = 512). */
export function baselineGrid(): AdaptiveBaselineInput[] {
  const levels = [undefined, 1, 2, 3] as const;
  const out: AdaptiveBaselineInput[] = [];
  for (const complexityLevel of levels)
    for (const recommendedComplexity of levels)
      for (const assessmentSupportLevel of levels)
        for (let bits = 0; bits < 8; bits += 1)
          out.push({
            ...(complexityLevel != null ? { complexityLevel } : {}),
            ...(recommendedComplexity != null ? { recommendedComplexity } : {}),
            ...(assessmentSupportLevel != null ? { assessmentSupportLevel } : {}),
            soundEnabled: Boolean(bits & 1),
            vibrationEnabled: Boolean(bits & 2),
            visualFeedbackEnabled: Boolean(bits & 4),
          });
  return out;
}

/** Every combination of the four mapped domain scores, each missing or 1–3 (4^4 = 256). */
export function domainGrid(): AdaptiveBaselineInput[] {
  const levels = [undefined, 1, 2, 3] as const;
  const out: AdaptiveBaselineInput[] = [];
  for (const communication of levels)
    for (const social of levels)
      for (const adaptive of levels)
        for (const play of levels) {
          const domainScores: Record<string, number> = {};
          if (communication != null) domainScores.communication = communication;
          if (social != null) domainScores.social = social;
          if (adaptive != null) domainScores.adaptive = adaptive;
          if (play != null) domainScores.play = play;
          out.push({ domainScores });
        }
  return out;
}

/** Scalars of a state, flattened, for comparison and range checks. */
export function scalars(s: AdaptiveStateVector): Record<string, number> {
  return {
    communicationAccess: s.communicationAccess,
    regulationStability: s.regulationStability,
    "sensoryLoad.sound": s.sensoryLoad.sound,
    "sensoryLoad.visual": s.sensoryLoad.visual,
    "sensoryLoad.haptic": s.sensoryLoad.haptic,
    presentationPacePreset: s.presentationPacePreset,
    executiveFunctionSupportNeed: s.executiveFunctionSupportNeed,
    interactionTolerance: s.interactionTolerance,
    transitionReadiness: s.transitionReadiness,
    sessionDemand: s.sessionDemand,
  };
}

/** Fields where `actual` and `expected` differ by more than TOLERANCE (non-scalars compared exactly). */
export function differences(actual: AdaptiveStateVector, expected: AdaptiveStateVector): string[] {
  const out: string[] = [];
  const a = scalars(actual);
  const e = scalars(expected);
  for (const k of Object.keys(e)) if (!(Math.abs(a[k] - e[k]) <= TOLERANCE)) out.push(`${k}: expected ${e[k]}, got ${a[k]}`);
  if (actual.schemaVersion !== expected.schemaVersion) out.push(`schemaVersion: expected ${expected.schemaVersion}, got ${actual.schemaVersion}`);
  if (JSON.stringify(actual.supports) !== JSON.stringify(expected.supports)) out.push(`supports: expected ${JSON.stringify(expected.supports)}, got ${JSON.stringify(actual.supports)}`);
  // ADP-2: the unscored list (order included) and the Talk gain.
  const listA = JSON.stringify(actual.unscoredFields ?? null);
  const listE = JSON.stringify(expected.unscoredFields ?? null);
  if (listA !== listE) out.push(`unscoredFields: expected ${listE}, got ${listA}`);
  const gainA = actual.aacCommunicationGain;
  const gainE = expected.aacCommunicationGain;
  if ((gainA == null) !== (gainE == null) || Math.abs((gainA ?? 0) - (gainE ?? 0)) > TOLERANCE) {
    out.push(`aacCommunicationGain: expected ${gainE}, got ${gainA}`);
  }
  return out;
}

export function isDeepFrozen(value: unknown): boolean {
  if (value == null || typeof value !== "object") return true;
  if (!Object.isFrozen(value)) return false;
  return Object.values(value as Record<string, unknown>).every(isDeepFrozen);
}
