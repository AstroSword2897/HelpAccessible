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
import type { IStorage } from "./storage/types";
import { recordInstructionalDecisionMetrics } from "./observability/metrics";

export function gateDecisionFor(interventionId: InterventionId, ctx: InstructionalSafetyContext): InstructionalSafetyDecision {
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
      const decision = gateDecisionFor(rec.interventionId, ctx);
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
export function splitByGate<T extends { interventionId: InterventionId }>(
  items: readonly T[],
  ctx: InstructionalSafetyContext,
): GateSplit<T> {
  const decided = items.map((item) => ({ item, decision: gateDecisionFor(item.interventionId, ctx) }));
  return {
    allowed: decided.filter((d) => d.decision.eligible).map((d) => d.item),
    refused: decided.filter((d) => !d.decision.eligible),
  };
}

/** Logs the caregiver's choice of each intervention through commit(), allowed or not (ADR-004). */
export async function commitCarePlanChoices(
  storage: IStorage,
  ctx: InstructionalSafetyContext,
  interventionIds: readonly InterventionId[],
): Promise<void> {
  for (const id of interventionIds) {
    await commit(gateDecisionFor(id, ctx), {
      childId: ctx.childId,
      storage,
      reviewQueueApproved: true,
      onCommitted: recordInstructionalDecisionMetrics,
    });
  }
}
