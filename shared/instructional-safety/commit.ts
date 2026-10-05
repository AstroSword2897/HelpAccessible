import type { InstructionalSafetyDecision } from "./decision";

export type InstructionalDecisionWriter = {
  insertInstructionalDecision: (row: {
    childId: number;
    decision: InstructionalSafetyDecision;
  }) => Promise<unknown>;
};

const AUTO_APPLY_REASONS = new Set<InstructionalSafetyDecision["reason"]>([
  "approved",
  "safety_critical_accommodation",
  "learner_requested",
]);

export function canAutoApply(
  decision: InstructionalSafetyDecision,
  reviewQueueApproved = false,
): boolean {
  // ML is advisory-only (AUX-90): it applies only after a reviewer approves it in the review
  // queue — never automatically, whatever evaluate() decided or the registry row says. Enforced
  // here because this is the only place a decision becomes applied.
  if (decision.source === "ml") return reviewQueueApproved && decision.eligible;
  if (reviewQueueApproved && decision.eligible) return true;
  if (!decision.eligible) return false;
  if (decision.requiresHumanReview) return false;
  return AUTO_APPLY_REASONS.has(decision.reason);
}

export type CommitContext = {
  childId: number;
  storage: InstructionalDecisionWriter;
  reviewQueueApproved?: boolean;
  onCommitted?: (decision: InstructionalSafetyDecision) => void;
};

/**
 * Sole writer of `applied: true`, UI-apply permission, and `insertInstructionalDecision`.
 * Persists every decision, including rejects.
 */
export async function commit(
  decision: InstructionalSafetyDecision,
  ctx: CommitContext,
): Promise<InstructionalSafetyDecision> {
  const next: InstructionalSafetyDecision = {
    ...decision,
    applied: canAutoApply(decision, ctx.reviewQueueApproved),
  };
  await ctx.storage.insertInstructionalDecision({
    childId: ctx.childId,
    decision: next,
  });
  ctx.onCommitted?.(next);
  return next;
}
