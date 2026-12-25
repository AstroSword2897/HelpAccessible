/**
 * C-2 F2: the safety gate decides for the real child; the care plan records only what it allowed.
 *
 * B6 runs its own child-free evaluate() so the pipeline stays a pure, cacheable function. The server then
 * re-evaluates each recommendation with the child's live context (instructionalContext.ts), and that is the
 * decision shown to the caregiver and enforced at apply. At apply, the caregiver's choice is the human
 * review: commit() logs every choice to instructional_decisions and marks it applied only if the gate
 * found it eligible (canAutoApply with review approval).
 */
import { evaluate } from "@shared/instructional-safety/evaluate";
import { commit } from "@shared/instructional-safety/commit";
import type { InstructionalSafetyContext, InstructionalSafetyDecision } from "@shared/instructional-safety";
import { INTERVENTION_STRATEGY_MAP } from "@shared/instructional-safety/strategyMaps";
import type { InterventionId } from "@shared/behavior/interventionCatalog";
import type { BehaviorRecommendations } from "@shared/behavior/recommendations";
import type { RankedIntervention } from "@shared/behavior/interventionRules";
import type { IStorage } from "./storage/types";
import { recordInstructionalDecisionMetrics } from "./observability/metrics";
import { withSignoff } from "./behavior/signedPairs";
import { withFeatureAvailable } from "./behavior/featureAvailability";

/**
 * The gate's decision for one intervention and this child. With `ruleIds` (the BLM `pattern→intervention` keys of
 * every rule that triggered it), clinical sign-off applies too (plan 2.1, A-12; SIGN-2): an idea with any unsigned rule
 * is refused in production. An intervention that needs a feature off in this release is refused (A-13).
 */
export function gateDecisionFor(
  interventionId: InterventionId,
  ctx: InstructionalSafetyContext,
  ruleIds: readonly string[] = [],
): InstructionalSafetyDecision {
  // Feature availability last, so an idea nobody could follow in this release says so whatever its sign-off.
  return withFeatureAvailable(withSignoff(evaluateIntervention(interventionId, ctx), ruleIds), interventionId);
}

/**
 * SIGN-2: every rule that triggered a (possibly merged) idea, once each: the trace's rules plus one per named pattern.
 * With neither, `unknown→<idea>`, which is never signed, so an idea without a named trigger never passes as signed.
 */
export function triggeringRuleIds(
  rec: Pick<RankedIntervention, "interventionId" | "triggeredByPatterns" | "trace">,
): string[] {
  const ruleIds = new Set([
    ...rec.trace.map((step) => step.ruleId),
    ...rec.triggeredByPatterns.map((patternId) => `${patternId}→${rec.interventionId}`),
  ]);
  return ruleIds.size > 0 ? [...ruleIds] : [`unknown→${rec.interventionId}`];
}

/** Each idea's triggering rules, so apply decides on the same rules as the card (SIGN-2). */
export function ruleIdsByIntervention(recs: BehaviorRecommendations): ReadonlyMap<string, readonly string[]> {
  return new Map(recs.recommendations.map((rec) => [rec.interventionId, triggeringRuleIds(rec)]));
}

/** The idea's triggering rules; an id the map lacks falls back to the rule stored on the item. */
function ruleIdsFor(item: { interventionId: InterventionId; sourceRuleId?: string }, rules: ReadonlyMap<string, readonly string[]>) {
  return rules.get(item.interventionId) ?? (item.sourceRuleId ? [item.sourceRuleId] : []);
}

function evaluateIntervention(interventionId: InterventionId, ctx: InstructionalSafetyContext): InstructionalSafetyDecision {
  return evaluate(
    {
      source: "behavior_intervention",
      actionId: interventionId,
      strategyId: INTERVENTION_STRATEGY_MAP[interventionId] ?? undefined,
      payload: { interventionId },
    },
    ctx,
  );
}

/** The recommendations with the gate's decision for this child in place of B6's child-free one. */
export function gateRecommendations(recs: BehaviorRecommendations, ctx: InstructionalSafetyContext): BehaviorRecommendations {
  return {
    ...recs,
    recommendations: recs.recommendations.map((rec) => {
      // Apply decides on the same rules through ruleIdsByIntervention, so the card and apply agree.
      const decision = gateDecisionFor(rec.interventionId, ctx, triggeringRuleIds(rec));
      return {
        ...rec,
        strategyId: decision.strategyId,
        evidenceTier: decision.evidenceTier,
        reviewState: decision.reviewState,
        eligible: decision.eligible,
        reason: decision.reason,
      };
    }),
  };
}

export type GateSplit<T> = {
  allowed: T[];
  refused: { item: T; decision: InstructionalSafetyDecision }[];
};

/** Splits the caregiver's chosen items by the gate's decision for this child, one evaluation per item. */
export function splitByGate<T extends { interventionId: InterventionId; sourceRuleId?: string }>(
  items: readonly T[],
  ctx: InstructionalSafetyContext,
  rules: ReadonlyMap<string, readonly string[]>,
): GateSplit<T> {
  const decided = items.map((item) => ({ item, decision: gateDecisionFor(item.interventionId, ctx, ruleIdsFor(item, rules)) }));
  return {
    allowed: decided.filter((d) => d.decision.eligible).map((d) => d.item),
    refused: decided.filter((d) => !d.decision.eligible),
  };
}

/** Logs the caregiver's choice of each intervention through commit(), allowed or not (ADR-004). */
export async function commitCarePlanChoices(
  storage: IStorage,
  ctx: InstructionalSafetyContext,
  choices: readonly { interventionId: InterventionId; sourceRuleId?: string }[],
  rules: ReadonlyMap<string, readonly string[]>,
): Promise<void> {
  for (const choice of choices) {
    await commit(gateDecisionFor(choice.interventionId, ctx, ruleIdsFor(choice, rules)), {
      childId: ctx.childId,
      storage,
      reviewQueueApproved: true,
      onCommitted: recordInstructionalDecisionMetrics,
    });
  }
}
