import { ADAPTIVE_THRESHOLDS } from "@shared/adaptive/constants";
import { isAdaptiveFieldScored, type AdaptiveStateVector } from "@shared/adaptive/model";
import {
  ADAPTIVE_POLICY_RULES,
  type AdaptivePolicyAction,
  type AdaptivePolicyEvaluation,
} from "@shared/adaptive/policies";
import type { InstructionalCandidate } from "./candidate";
import type { InstructionalSafetyContext } from "./context";
import type { InstructionalSafetyDecision } from "./decision";
import { canAutoApply } from "./commit";
import { evaluate, payloadActions } from "./evaluate";
import type { DerivedUiContract } from "@shared/adaptive/uiContract";
import { deriveUiContract } from "@shared/adaptive/uiContract";
import { mapStateToLandscape, type AdaptiveLandscapeDefinition } from "@shared/adaptive/landscapes";
import { POLICY_STRATEGY_MAP } from "./strategyMaps";

export function toPolicyCandidates(evaluation: AdaptivePolicyEvaluation): InstructionalCandidate[] {
  const candidates: InstructionalCandidate[] = [];
  for (const step of evaluation.trace) {
    if (!step.applied) continue;
    const rule = ADAPTIVE_POLICY_RULES.find((item) => item.id === step.ruleId);
    if (!rule) continue;
    candidates.push({
      source: "adaptive_policy",
      actionId: rule.id,
      strategyId: POLICY_STRATEGY_MAP[rule.id],
      payload: rule.action,
    });
  }
  return candidates;
}

export function landscapeHeuristicCandidates(state: AdaptiveStateVector): InstructionalCandidate[] {
  const candidates: InstructionalCandidate[] = [];
  // ADP-2 §3.2: a field still holding the unanswered-domain placeholder is not considered.
  const regulationScored = isAdaptiveFieldScored(state, "regulationStability");
  if (
    (regulationScored && state.regulationStability < ADAPTIVE_THRESHOLDS.regulationCritical) ||
    state.sensoryLoad.sound >= ADAPTIVE_THRESHOLDS.sensoryCritical ||
    state.sensoryLoad.visual >= ADAPTIVE_THRESHOLDS.sensoryCritical
  ) {
    candidates.push({
      source: "heuristic",
      actionId: "heuristic-minimal-overload",
      strategyId: "sensory_reduction",
      payload: { type: "SELECT_LANDSCAPE", landscape: "MINIMAL_OVERLOAD" } satisfies AdaptivePolicyAction,
    });
    return candidates;
  }

  if (
    (regulationScored && state.regulationStability < ADAPTIVE_THRESHOLDS.regulationLow) ||
    state.transitionReadiness < ADAPTIVE_THRESHOLDS.transitionLow
  ) {
    candidates.push({
      source: "heuristic",
      actionId: "heuristic-calm-regulation",
      strategyId: POLICY_STRATEGY_MAP["heuristic-calm-regulation"],
      payload: { type: "SELECT_LANDSCAPE", landscape: "CALM_REGULATION" } satisfies AdaptivePolicyAction,
    });
  }

  if (
    isAdaptiveFieldScored(state, "communicationAccess") &&
    state.communicationAccess < ADAPTIVE_THRESHOLDS.communicationCritical
  ) {
    candidates.push({
      source: "heuristic",
      actionId: "heuristic-structured-aac",
      strategyId: POLICY_STRATEGY_MAP["heuristic-structured-aac"],
      payload: { type: "SELECT_LANDSCAPE", landscape: "STRUCTURED_AAC" } satisfies AdaptivePolicyAction,
    });
  }

  if (
    state.sessionDemand < ADAPTIVE_THRESHOLDS.sessionDemandLow &&
    state.presentationPacePreset >= 0.55
  ) {
    candidates.push({
      source: "heuristic",
      actionId: "heuristic-focused-learning",
      strategyId: POLICY_STRATEGY_MAP["heuristic-focused-learning"],
      payload: { type: "SELECT_LANDSCAPE", landscape: "FOCUSED_LEARNING" } satisfies AdaptivePolicyAction,
    });
  }

  return candidates;
}

function actionTargetKey(action: AdaptivePolicyAction): string {
  switch (action.type) {
    case "SELECT_LANDSCAPE":
      return "landscape";
    case "SET_MAX_SIMULTANEOUS_CHOICES":
      return "choices";
    case "SET_SINGLE_FOCUS":
      return "singleFocus";
    case "SET_TRANSITION_GATING":
      return "transitionGate";
    case "SET_INTERACTION_DENSITY":
      return "interactionDensity";
    case "SET_SENSORY_INTENSITY":
      return `sensory:${action.channel}`;
  }
}

export function collectAdaptiveCandidates(
  evaluation: AdaptivePolicyEvaluation,
  state: AdaptiveStateVector,
): InstructionalCandidate[] {
  return [...toPolicyCandidates(evaluation), ...landscapeHeuristicCandidates(state)];
}

export function evaluateAdaptiveCandidates(
  evaluation: AdaptivePolicyEvaluation,
  state: AdaptiveStateVector,
  ctx: InstructionalSafetyContext,
): InstructionalSafetyDecision[] {
  return collectAdaptiveCandidates(evaluation, state).map((candidate) => evaluate(candidate, ctx));
}

export function filterEvaluationByDecisions(
  evaluation: AdaptivePolicyEvaluation,
  decisions: InstructionalSafetyDecision[],
): AdaptivePolicyEvaluation {
  const appliedIds = new Set(
    decisions.filter((decision) => decision.applied).map((decision) => decision.actionId),
  );
  const claimed = new Set<string>();
  const resolvedActions: AdaptivePolicyAction[] = [];
  // First applied decision claims a target key. Deterministic decisions always go first, so an
  // ML suggestion can only fill a key no rule claimed — never displace one (AUX-90), whatever
  // order the caller collected candidates in.
  const deterministicFirst = [
    ...decisions.filter((decision) => decision.source !== "ml"),
    ...decisions.filter((decision) => decision.source === "ml"),
  ];

  for (const decision of deterministicFirst) {
    if (!decision.applied) continue;
    for (const action of payloadActions(decision.candidate)) {
      const key = actionTargetKey(action);
      if (claimed.has(key)) continue;
      claimed.add(key);
      resolvedActions.push(action);
    }
  }

  return {
    ...evaluation,
    matchedRuleIds: evaluation.matchedRuleIds.filter((id) => appliedIds.has(id)),
    resolvedActions,
    trace: evaluation.trace.map((step) => {
      if (!step.matched) return step;
      const applied = appliedIds.has(step.ruleId);
      return {
        ...step,
        applied,
        reason: applied ? "applied" : "conflict",
      };
    }),
  };
}

export function resolveGatedAdaptiveView(args: {
  childId: number;
  state: AdaptiveStateVector;
  evaluation: AdaptivePolicyEvaluation;
  ctx: InstructionalSafetyContext;
  reviewQueueApproved?: boolean;
}): {
  evaluation: AdaptivePolicyEvaluation;
  landscape: AdaptiveLandscapeDefinition;
  uiContract: DerivedUiContract;
  decisions: InstructionalSafetyDecision[];
} {
  const unevaluated = collectAdaptiveCandidates(args.evaluation, args.state);
  const decided = unevaluated.map((candidate) => evaluate(candidate, args.ctx));
  const decisions = decided.map((decision) => ({
    ...decision,
    applied: canAutoApply(decision, args.reviewQueueApproved),
  }));
  const evaluation = filterEvaluationByDecisions(args.evaluation, decisions);
  const landscape = mapStateToLandscape(args.state, evaluation);
  const uiContract = deriveUiContract({
    childId: args.childId,
    state: args.state,
    landscape,
    evaluation,
  });
  return { evaluation, landscape, uiContract, decisions };
}
