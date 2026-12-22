/**
 * AV-01 independent reference for reduceAdaptiveState (docs/verification/AV-01-adaptive-state.md §3.1).
 *
 * Written from the requirement table, not from the production reducer. It imports types only: no production
 * function or constant. av01.independence.test.ts enforces that. It does not validate input; the tests check
 * refusals against the production schema separately (ADP-REQ-21/22).
 */
import type { AdaptiveEventEnvelope } from "@shared/adaptive/events";
import type { AdaptiveStateVector } from "@shared/adaptive/model";

type Scalar =
  | "communicationAccess"
  | "regulationStability"
  | "executiveFunctionSupportNeed"
  | "interactionTolerance"
  | "transitionReadiness"
  | "sessionDemand";

/**
 * One step of a transition: absolute sets, then a channel raise, then clamped additions in the listed order, then a
 * sensory settle. `talkGain` records the communicationAccess the step actually added (ADP-2 §3.3).
 */
type Step = {
  set?: Partial<Record<Scalar, number>>;
  add?: Array<[Scalar, number]>;
  settle?: number;
  raiseChannel?: { channel: "sound" | "visual" | "haptic"; value: number };
  talkGain?: true;
};

/** ADP-2 §3.2: the assessed fields, in the order the state lists them when unscored. */
const ASSESSED: readonly Scalar[] = [
  "communicationAccess",
  "regulationStability",
  "executiveFunctionSupportNeed",
  "interactionTolerance",
];

const LOW = 0;
const HIGH = 1;

/** The reference's own clamp: NaN and ±Infinity become LOW (ADP-REQ-20). */
export function refClamp(x: number): number {
  if (!Number.isFinite(x)) return LOW;
  if (x < LOW) return LOW;
  if (x > HIGH) return HIGH;
  return x;
}

/** The transition table from §3.1, one row per event type. Returns the steps to apply, in order. */
function stepsFor(event: AdaptiveEventEnvelope): Step[] {
  switch (event.eventType) {
    case "BASELINE_INITIALIZED":
    case "VOICE_PLAYBACK_REQUESTED":
    case "BASELINE_RECONCILED":
      return [];
    case "SESSION_STARTED":
      return [{ set: { sessionDemand: 0.2 }, add: [["transitionReadiness", 0.05]], settle: 0.3 }];
    case "COMMUNICATION_SUCCEEDED": {
      const one: Step = { add: [["communicationAccess", 0.08], ["regulationStability", 0.03]], settle: 0.05, talkGain: true };
      return Array.from({ length: event.payload.count ?? 1 }, () => one);
    }
    case "PROMPT_STARTED":
      return [{ add: [["sessionDemand", 0.12], ["transitionReadiness", -0.08], ["executiveFunctionSupportNeed", 0.04]] }];
    case "PROMPT_COMPLETED": {
      const ok = event.payload.correct;
      return [{ add: [["sessionDemand", -0.05], ["regulationStability", ok ? 0.04 : -0.04], ["communicationAccess", ok ? 0.02 : -0.01]] }];
    }
    case "GAME_STARTED":
      return [{ add: [["sessionDemand", 0.1], ["interactionTolerance", -0.02]] }];
    case "GAME_COMPLETED":
      return [{ add: [["sessionDemand", -0.04], ["regulationStability", event.payload.correct ? 0.03 : -0.03]] }];
    case "MODE_SWITCH_REQUESTED":
      return [{ add: [["transitionReadiness", -0.02]] }];
    case "REGULATION_ENTER_REQUESTED":
      return [{ add: [["regulationStability", 0.05], ["sessionDemand", -0.05], ["transitionReadiness", 0.08]] }];
    case "REGULATION_EXIT_REQUESTED":
      return [{
        add: [["transitionReadiness", 0.14], ["regulationStability", 0.1], ["interactionTolerance", 0.05], ["sessionDemand", -0.04]],
        settle: 0.3,
      }];
    case "BREAK_REQUESTED":
    case "STOP_REQUESTED":
      return [{ add: [["sessionDemand", -0.05]] }];
    case "SENSORY_OVERLOAD_DETECTED": {
      const i = event.payload.intensity;
      return [{
        raiseChannel: { channel: event.payload.channel, value: i },
        add: [["regulationStability", -(i * 0.2)], ["interactionTolerance", -(i * 0.15)], ["sessionDemand", i * 0.1]],
      }];
    }
    case "STABILITY_SIGNAL_RECORDED": {
      const p = event.payload;
      const set: Partial<Record<Scalar, number>> = {};
      if (p.regulationStability != null) set.regulationStability = p.regulationStability;
      if (p.transitionReadiness != null) set.transitionReadiness = p.transitionReadiness;
      if (p.interactionTolerance != null) set.interactionTolerance = p.interactionTolerance;
      return [{ set }];
    }
  }
}

function applyStep(state: AdaptiveStateVector, step: Step): AdaptiveStateVector {
  const next: AdaptiveStateVector = { ...state, sensoryLoad: { ...state.sensoryLoad }, supports: { ...state.supports } };
  for (const [field, value] of Object.entries(step.set ?? {}) as Array<[Scalar, number]>) next[field] = refClamp(value);
  if (step.raiseChannel) {
    // ADP-2 §3.4: a reading only raises the channel.
    const { channel, value } = step.raiseChannel;
    next.sensoryLoad[channel] = Math.max(next.sensoryLoad[channel], refClamp(value));
  }
  const accessBefore = next.communicationAccess;
  for (const [field, delta] of step.add ?? []) next[field] = refClamp(next[field] + delta);
  if (step.talkGain) {
    next.aacCommunicationGain = refClamp((next.aacCommunicationGain ?? 0) + next.communicationAccess - accessBefore);
  }
  if (step.settle != null) {
    next.sensoryLoad = {
      sound: refClamp(next.sensoryLoad.sound - step.settle),
      visual: refClamp(next.sensoryLoad.visual - step.settle),
      haptic: refClamp(next.sensoryLoad.haptic - step.settle),
    };
  }
  return next;
}

/** The expected next state for a valid version-2 state and a valid event. */
export function referenceReduce(state: AdaptiveStateVector, event: AdaptiveEventEnvelope): AdaptiveStateVector {
  const next = stepsFor(event).reduce(applyStep, { ...state, sensoryLoad: { ...state.sensoryLoad }, supports: { ...state.supports } });
  // ADP-2 §3.2: a field the event changed is real data and leaves the unscored list; an empty list is dropped.
  const still = ASSESSED.filter((field) => (state.unscoredFields ?? []).includes(field as never) && next[field] === state[field]);
  const { unscoredFields: _dropped, ...rest } = next;
  return (still.length > 0 ? { ...rest, unscoredFields: still } : rest) as AdaptiveStateVector;
}
