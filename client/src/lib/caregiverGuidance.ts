/**
 * Consolidation package 4 (docs/behavior/CAREGIVER_GUIDANCE.md §1): where each thing goes in the one "This week"
 * section. Pure functions, so the page only fetches and renders.
 * - An active plan item sits in "In your plan", or in "Needs review" when the BLM marks it stalled or the caregiver's
 *   latest report is "Didn't help", "Not a fit" or "Needs support".
 * - "What to do next" shows only ideas not already in the plan, so each idea appears once.
 */
import type { CaregiverOutcomeReport, InterventionFeedback } from "@shared/behavior/feedbackContract";

export type PlanItemInput = {
  id: number;
  interventionId: string | null;
  goalText: string;
  reviewDate: string | Date | null;
  status: string | null;
};

export type GuidanceReport = {
  interventionId: string;
  carePlanItemId: number | null;
  report: CaregiverOutcomeReport;
  reportedAt: string;
};

export type ReviewReason = "stalled" | "reported";

export type GuidancePlanItem = {
  id: number;
  interventionId: string | null;
  goalText: string;
  reviewDate: string | null;
  lastCompletedAt: string | null;
  latestReport: GuidanceReport | null;
  reviewReason: ReviewReason | null;
};

/** Reports that ask for another look at the idea. "Tried it" and "Helped" keep it in the plan. */
export const REVIEW_REPORTS: ReadonlySet<CaregiverOutcomeReport> = new Set(["did_not_help", "not_a_fit", "needs_support"]);

/** A plan item without a status is active (the column's default). */
export function isActivePlanItem(item: Pick<PlanItemInput, "status">): boolean {
  return item.status == null || item.status === "active";
}

function toIso(value: string | Date | null): string | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function newest<T>(values: readonly T[], at: (v: T) => string): T | null {
  let best: T | null = null;
  for (const v of values) if (best === null || Date.parse(at(v)) > Date.parse(at(best))) best = v;
  return best;
}

/**
 * The newest report about this plan item, by report time: one that names the item, or one about the same idea that
 * names no item. A report naming another item never applies here, even for the same idea.
 */
export function latestReportForItem(item: Pick<PlanItemInput, "id" | "interventionId">, reports: readonly GuidanceReport[]): GuidanceReport | null {
  if (!item.interventionId) return null;
  const mine = reports.filter(
    (r) => r.carePlanItemId === item.id || (r.carePlanItemId === null && r.interventionId === item.interventionId),
  );
  return newest(mine, (r) => r.reportedAt);
}

/** The latest completion time per idea across several sources (each may be partial), as ISO strings. */
export function latestCompletionByIntervention(
  sources: ReadonlyArray<Readonly<Record<string, string | null | undefined>>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const source of sources) {
    for (const [id, at] of Object.entries(source)) {
      if (!at || Number.isNaN(Date.parse(at))) continue;
      if (!out[id] || Date.parse(at) > Date.parse(out[id])) out[id] = at;
    }
  }
  return out;
}

function reviewReasonFor(feedback: InterventionFeedback | undefined, latest: GuidanceReport | null): ReviewReason | null {
  if (feedback?.status === "stalled") return "stalled";
  if (latest && REVIEW_REPORTS.has(latest.report)) return "reported";
  return null;
}

export function placePlanItems(input: {
  items: readonly PlanItemInput[];
  feedbackByIntervention: Readonly<Record<string, InterventionFeedback | undefined>>;
  reports: readonly GuidanceReport[];
  lastCompletedByIntervention: Readonly<Record<string, string | null | undefined>>;
}): { inPlan: GuidancePlanItem[]; needsReview: GuidancePlanItem[] } {
  const placed = input.items.filter(isActivePlanItem).map((item): GuidancePlanItem => {
    const id = item.interventionId;
    const latestReport = latestReportForItem(item, input.reports);
    return {
      id: item.id,
      interventionId: id,
      goalText: item.goalText,
      reviewDate: toIso(item.reviewDate),
      lastCompletedAt: id ? input.lastCompletedByIntervention[id] ?? null : null,
      latestReport,
      reviewReason: id ? reviewReasonFor(input.feedbackByIntervention[id], latestReport) : null,
    };
  });
  return {
    inPlan: placed.filter((i) => i.reviewReason === null),
    needsReview: placed.filter((i) => i.reviewReason !== null),
  };
}

/** Recommendations whose idea has no active plan item. */
export function newIdeas<T extends { interventionId: string }>(recommendations: readonly T[], items: readonly PlanItemInput[]): T[] {
  const inPlan = new Set(items.filter(isActivePlanItem).map((i) => i.interventionId));
  return recommendations.filter((r) => !inPlan.has(r.interventionId));
}

/** The assessment's recommended tablet complexity and the applied one, when both exist and differ. */
export function complexityMismatch(
  assessment: { recommendedComplexity: number } | null | undefined,
  profile: { complexityLevel: number } | null | undefined,
): { recommended: number; applied: number } | null {
  if (!assessment || !profile) return null;
  if (assessment.recommendedComplexity === profile.complexityLevel) return null;
  return { recommended: assessment.recommendedComplexity, applied: profile.complexityLevel };
}

/** What "What to do next" says when it has no new idea to show. */
export function nextEmptyMessage(state: { awaitingClinicalReview: boolean; hasPatterns: boolean; allInPlan: boolean }): string {
  if (state.awaitingClinicalReview) {
    return "Suggestions will appear here once our clinical team has reviewed them. You can still log moments and use your care plan.";
  }
  if (state.allInPlan) return "Everything we'd suggest right now is already in your plan.";
  if (state.hasPatterns) {
    return "We've noticed some patterns, but there's nothing new to suggest right now. Keep logging moments, and suggestions will update as we learn more.";
  }
  return "Not enough observations yet. Log a few moments (what happened before, what your child did, and what happened after), and suggestions will appear here.";
}
