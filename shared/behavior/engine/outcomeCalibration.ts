/**
 * Outcome feedback, per intervention (C-2 §3.1; owner decision 2026-10-16). Deterministic.
 *
 * Pattern confidence comes from observations only: caregiver actions say nothing about the child's
 * behaviour, so feedback never touches B3. Each recommended intervention instead gets feedback from its own
 * records: its care-plan item (the measurable goal and review date the caregiver accepted) and its
 * completions.
 * - new        not in the care plan;
 * - in_plan    in the care plan, review date not yet reached (or already tried since it was added);
 * - practising completed within the last 7 days;
 * - stalled    in the care plan, its review date has passed, and it has not been tried since it was added.
 *
 * Placement follows what a BCBA does when a plan is not being carried out: look at what is getting in the
 * way, train, adapt (docs/backlog/C-2-blm-decisions.md §2). So a stalled intervention steps back (+25
 * priority, ranked lower) and carries a "barriers" prompt; it is never repeated more loudly.
 */

export const OutcomeCalibration = {
  practisingWindowDays: 7,
  /** Added to effectivePriority (lower ranks first), so a stalled intervention steps back. */
  stalledStepBack: 25,

  /** Flag possible adverse outcome when high-severity count rises post-intervention */
  adverseHighCountDelta: 2,
} as const;

export type InterventionFeedbackStatus = "new" | "in_plan" | "practising" | "stalled";

export type InterventionFeedback = {
  status: InterventionFeedbackStatus;
  lastCompletedAt?: string;
  /** Present when the caregiver should be asked what is in the way (stalled). */
  reviewPrompt?: "barriers";
  /** The measurable goal: the care-plan item's goal, or the template goal when not in the plan. */
  suggestedTarget?: string;
  /** The care-plan item's review date (YYYY-MM-DD), when in the plan. */
  nextReviewAt?: string;
};

/** The intervention's active care-plan item, as the engine context carries it. */
export type CarePlanEntry = { appliedAt: string; reviewDate: string; goalText: string };

export type InterventionFeedbackInput = {
  carePlan?: CarePlanEntry;
  lastCompletedAt?: string;
  templateGoal?: string;
  now: Date;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const time = (iso: string | undefined) => (iso ? new Date(iso).getTime() : Number.NaN);

export function interventionFeedback(input: InterventionFeedbackInput): {
  feedback: InterventionFeedback;
  priorityAdjustment: number;
} {
  const nowMs = input.now.getTime();
  const lastMs = time(input.lastCompletedAt);
  const lastCompletedAt = Number.isFinite(lastMs) && lastMs <= nowMs ? input.lastCompletedAt : undefined;
  const plan = input.carePlan;
  const base = {
    lastCompletedAt,
    suggestedTarget: plan?.goalText ?? input.templateGoal,
    nextReviewAt: plan ? new Date(plan.reviewDate).toISOString().slice(0, 10) : undefined,
  };

  // A completion is only evidence that an accepted plan item was tried. Without a plan, showing
  // "practising" implies the suggested idea was saved and that its outcome is known.
  if (plan && lastCompletedAt && nowMs - lastMs <= OutcomeCalibration.practisingWindowDays * DAY_MS) {
    return { feedback: { status: "practising", ...base }, priorityAdjustment: 0 };
  }
  if (plan) {
    const triedSinceAdded = lastCompletedAt !== undefined && lastMs >= time(plan.appliedAt);
    if (!triedSinceAdded && nowMs > time(plan.reviewDate)) {
      return {
        feedback: { status: "stalled", reviewPrompt: "barriers", ...base },
        priorityAdjustment: OutcomeCalibration.stalledStepBack,
      };
    }
    return { feedback: { status: "in_plan", ...base }, priorityAdjustment: 0 };
  }
  return { feedback: { status: "new", ...base }, priorityAdjustment: 0 };
}

/**
 * Observational signal only — recorded in outcomeImpacts / engine trace.
 * Does not alter scoring, ranking, confidence, suppression, or recommendation visibility.
 */
export function detectPossibleAdverse(input: {
  priorSnapshotHighCount?: number;
  currentHighCount?: number;
  hadRecentCompletion?: boolean;
}): boolean {
  if (!input.hadRecentCompletion) return false;
  if (input.priorSnapshotHighCount == null || input.currentHighCount == null) return false;
  return (
    input.currentHighCount - input.priorSnapshotHighCount >= OutcomeCalibration.adverseHighCountDelta
  );
}
