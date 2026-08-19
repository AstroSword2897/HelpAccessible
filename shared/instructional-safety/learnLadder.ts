import { z } from "zod";
import type { InstructionalCandidate } from "./candidate";
import type { InstructionalSupport } from "./instructionalSupport";
import { LADDER_STRATEGY_MAP } from "./strategyMaps";

export const learnLadderStepSchema = z.enum([
  "wait",
  "offer_hint",
  "show_worked_example",
  "independent_retry",
  "reduce_complexity",
  "learner_choice",
]);
export type LearnLadderStep = z.infer<typeof learnLadderStepSchema>;

const STEP_ACTION_IDS: Record<LearnLadderStep, string> = {
  wait: "ladder-wait",
  offer_hint: "ladder-offer-hint",
  show_worked_example: "ladder-show-worked-example",
  independent_retry: "ladder-independent-retry",
  reduce_complexity: "ladder-reduce-complexity",
  learner_choice: "ladder-learner-choice",
};

const STEP_ORDER: LearnLadderStep[] = [
  "wait",
  "offer_hint",
  "show_worked_example",
  "independent_retry",
  "reduce_complexity",
  "learner_choice",
];

export function nextLearnLadderStep(
  current: LearnLadderStep,
  support: InstructionalSupport,
  promptCount: number,
): LearnLadderStep {
  if (promptCount >= support.maxPromptsPerItem) return "learner_choice";
  const index = STEP_ORDER.indexOf(current);
  let next = STEP_ORDER[Math.min(index + 1, STEP_ORDER.length - 1)] ?? "learner_choice";
  if (next === "show_worked_example" && support.workedExamplesAllowed === false) {
    next = "independent_retry";
  }
  if (next === "show_worked_example" && !support.promptModalities.includes("model")) {
    next = "independent_retry";
  }
  return next;
}

export function learnLadderCandidate(
  step: LearnLadderStep,
  payload: Record<string, unknown> = {},
): InstructionalCandidate {
  const actionId = STEP_ACTION_IDS[step];
  return {
    source: "instructional_ladder",
    actionId,
    strategyId: LADDER_STRATEGY_MAP[actionId],
    payload: { step, ...payload },
  };
}

export const LATENCY_LADDER_ACTIONS = [
  "extend_wait_time",
  "offer_simplify",
  "offer_break",
  "record_for_caregiver_review",
] as const;
export type LatencyLadderAction = (typeof LATENCY_LADDER_ACTIONS)[number];

/** Observable latency vs this child's own median — not an ML inner-state target. */
export function latencySupportCandidate(
  action: LatencyLadderAction,
  args: { trialMs: number; medianMs: number },
): InstructionalCandidate {
  const actionId =
    action === "extend_wait_time"
      ? "ladder-extend-wait"
      : action === "offer_simplify"
        ? "ladder-offer-simplify"
        : action === "offer_break"
          ? "ladder-offer-break"
          : "ladder-record-for-review";
  return {
    source: "instructional_ladder",
    actionId,
    strategyId: LADDER_STRATEGY_MAP[actionId],
    payload: { action, trialMs: args.trialMs, medianMs: args.medianMs },
  };
}

export const LATENCY_SLOWER_THAN_MEDIAN_RATIO = 1.5;

/** Skip, Help, Break, and Stop never mark the current Learn item incorrect. */
export function ladderSkipScoresAsFailure(): false {
  return false;
}

export function latencyActionIfSlower(trialMs: number, medianMs: number): LatencyLadderAction | null {
  if (!(medianMs > 0) || !(trialMs > medianMs * LATENCY_SLOWER_THAN_MEDIAN_RATIO)) return null;
  return "extend_wait_time";
}
