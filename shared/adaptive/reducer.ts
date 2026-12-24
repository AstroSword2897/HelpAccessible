import { ADAPTIVE_STATE_SCHEMA_VERSION } from "./constants";
import { adaptiveEventEnvelopeSchema, type AdaptiveEventEnvelope } from "./events";
import {
  adaptiveBaselineInputSchema,
  adaptiveStateVectorSchema,
  clampAdaptiveValue,
  deriveAdaptiveStateFromBaseline,
  withUnscoredFields,
  type AdaptiveBaselineInput,
  type AdaptiveScoredField,
  type AdaptiveStateVector,
} from "./model";
import { freezeAdaptiveValue } from "./guards";
import { migrateV1AdaptiveState } from "@shared/instructional-safety/compat/v1State";

function withDelta(value: number, delta: number): number {
  return clampAdaptiveValue(value + delta);
}

/**
 * How much each settling event lowers every sensory channel (2026-10-28). Sensory load used to stay at its peak for
 * good, which kept the gate on MINIMAL_OVERLOAD and help at its maximum. A new sensory signal raises it again.
 */
const SENSORY_SETTLE_ON_CALM_BREAK_EXIT = 0.3;
const SENSORY_SETTLE_ON_SESSION = 0.3;
const SENSORY_SETTLE_ON_COMMUNICATION = 0.05;

function settleSensoryLoad(state: AdaptiveStateVector, amount: number): void {
  for (const channel of Object.keys(state.sensoryLoad) as Array<keyof AdaptiveStateVector["sensoryLoad"]>) {
    state.sensoryLoad[channel] = clampAdaptiveValue(state.sensoryLoad[channel] - amount);
  }
}

/** ADP-2 §3.2: a field an event changed is real data from then on, so it leaves `unscoredFields`. */
function releaseChangedUnscoredFields(before: AdaptiveStateVector, after: AdaptiveStateVector): AdaptiveStateVector {
  const unscored = before.unscoredFields ?? [];
  if (unscored.length === 0) return after;
  const stillUnscored = new Set<AdaptiveScoredField>(unscored.filter((field) => after[field] === before[field]));
  return withUnscoredFields(after, stillUnscored);
}

export function createAdaptiveStateVector(
  baselineInput: AdaptiveBaselineInput,
): AdaptiveStateVector {
  const baseline = adaptiveBaselineInputSchema.parse(baselineInput);
  return freezeAdaptiveValue(deriveAdaptiveStateFromBaseline(baseline));
}

export function reduceAdaptiveState(
  currentState: AdaptiveStateVector,
  eventInput: AdaptiveEventEnvelope,
): AdaptiveStateVector {
  // DB rows may still carry state.schemaVersion=1; migrate before parse.
  const state = adaptiveStateVectorSchema.parse(migrateV1AdaptiveState(currentState));
  const event = adaptiveEventEnvelopeSchema.parse(eventInput);

  let next: AdaptiveStateVector = {
    ...state,
    sensoryLoad: { ...state.sensoryLoad },
    supports: { ...state.supports },
    schemaVersion: ADAPTIVE_STATE_SCHEMA_VERSION,
  };

  switch (event.eventType) {
    case "BASELINE_INITIALIZED":
      break;
    case "SESSION_STARTED":
      next.sessionDemand = 0.2;
      next.transitionReadiness = withDelta(next.transitionReadiness, 0.05);
      settleSensoryLoad(next, SENSORY_SETTLE_ON_SESSION);
      break;
    // 2026-10-28 (docs/ADAPTIVE_UI_NOTES.md): a child's own words are not task demand, and calm communication is a
    // sign of settling. Before, every tap raised sessionDemand and nothing in V1 lowered it, so help could never fade.
    // READY-1 §4.1: a grouped event is `count` successes in a row, so the state is what as many single events give.
    case "COMMUNICATION_SUCCEEDED":
      for (let i = 0; i < (event.payload.count ?? 1); i++) {
        const accessBefore = next.communicationAccess;
        next.communicationAccess = withDelta(next.communicationAccess, 0.08);
        // ADP-2 §3.3: record only the change that happened (after clamping), so reconcile can keep it.
        next.aacCommunicationGain = clampAdaptiveValue(
          (next.aacCommunicationGain ?? 0) + (next.communicationAccess - accessBefore),
        );
        next.regulationStability = withDelta(next.regulationStability, 0.03);
        settleSensoryLoad(next, SENSORY_SETTLE_ON_COMMUNICATION);
      }
      break;
    case "VOICE_PLAYBACK_REQUESTED":
      break;
    case "PROMPT_STARTED":
      next.sessionDemand = withDelta(next.sessionDemand, 0.12);
      next.transitionReadiness = withDelta(next.transitionReadiness, -0.08);
      next.executiveFunctionSupportNeed = withDelta(next.executiveFunctionSupportNeed, 0.04);
      break;
    case "PROMPT_COMPLETED": {
      next.sessionDemand = withDelta(next.sessionDemand, -0.05);
      next.regulationStability = withDelta(next.regulationStability, event.payload.correct ? 0.04 : -0.04);
      next.communicationAccess = withDelta(next.communicationAccess, event.payload.correct ? 0.02 : -0.01);
      break;
    }
    case "GAME_STARTED":
      next.sessionDemand = withDelta(next.sessionDemand, 0.1);
      next.interactionTolerance = withDelta(next.interactionTolerance, -0.02);
      break;
    case "GAME_COMPLETED":
      next.sessionDemand = withDelta(next.sessionDemand, -0.04);
      next.regulationStability = withDelta(next.regulationStability, event.payload.correct ? 0.03 : -0.03);
      break;
    case "MODE_SWITCH_REQUESTED":
      // Light cost only — a -0.06 hit per switch was trapping caregivers in CALM_REGULATION
      // (transitionReadiness < 0.4) and hiding Learn/Play after one or two taps.
      next.transitionReadiness = withDelta(next.transitionReadiness, -0.02);
      break;
    case "REGULATION_ENTER_REQUESTED":
      next.regulationStability = withDelta(next.regulationStability, 0.05);
      next.sessionDemand = withDelta(next.sessionDemand, -0.05);
      next.transitionReadiness = withDelta(next.transitionReadiness, 0.08);
      break;
    case "BREAK_REQUESTED":
    case "STOP_REQUESTED":
      next.sessionDemand = withDelta(next.sessionDemand, -0.05);
      break;
    case "REGULATION_EXIT_REQUESTED":
      next.transitionReadiness = withDelta(next.transitionReadiness, 0.14);
      next.regulationStability = withDelta(next.regulationStability, 0.1);
      next.interactionTolerance = withDelta(next.interactionTolerance, 0.05);
      next.sessionDemand = withDelta(next.sessionDemand, -0.04);
      settleSensoryLoad(next, SENSORY_SETTLE_ON_CALM_BREAK_EXIT);
      break;
    case "SENSORY_OVERLOAD_DETECTED":
      // ADP-2 §3.4 (owner, 2026-12-21): a reading only raises load; it comes down through the settles above.
      next.sensoryLoad[event.payload.channel] = Math.max(
        next.sensoryLoad[event.payload.channel],
        clampAdaptiveValue(event.payload.intensity),
      );
      next.regulationStability = withDelta(next.regulationStability, -(event.payload.intensity * 0.2));
      next.interactionTolerance = withDelta(next.interactionTolerance, -(event.payload.intensity * 0.15));
      next.sessionDemand = withDelta(next.sessionDemand, event.payload.intensity * 0.1);
      break;
    case "STABILITY_SIGNAL_RECORDED":
      if (event.payload.regulationStability != null) {
        next.regulationStability = clampAdaptiveValue(event.payload.regulationStability);
      }
      if (event.payload.transitionReadiness != null) {
        next.transitionReadiness = clampAdaptiveValue(event.payload.transitionReadiness);
      }
      if (event.payload.interactionTolerance != null) {
        next.interactionTolerance = clampAdaptiveValue(event.payload.interactionTolerance);
      }
      break;
    case "BASELINE_RECONCILED":
      // Merged in adaptiveEngine.applyAdaptiveEvent — reducer no-op here.
      break;
  }

  next = releaseChangedUnscoredFields(state, next);
  return freezeAdaptiveValue(adaptiveStateVectorSchema.parse(next));
}
