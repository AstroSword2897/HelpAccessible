/**
 * Consolidation package 4 (docs/behavior/CAREGIVER_GUIDANCE.md §1): where each thing goes in the one "This week"
 * section. Pure functions, so the page only fetches and renders.
 * - An active plan item sits in "In your plan", or in "Needs review" when the BLM marks it stalled or the caregiver's
 *   latest report is "Didn't help", "Not a fit" or "Needs support".
 * - "What to do next" shows only ideas not already in the plan, so each idea appears once.
 * - D1 (docs/backlog/D1-previous-plan-report-suggestions.md): a report about an item that a plan replace removed is
 *   never the new item's report. It is held as a suggestion on the same idea, saying which plan it came from.
 */
import { format, parseISO } from "date-fns";
import {
  CAREGIVER_OUTCOME_REPORT_LABELS,
  type CaregiverOutcomeReport,
  type InterventionFeedback,
} from "@shared/behavior/feedbackContract";
import { currentGoalText } from "@shared/behavior/carePlanPatch";
import type { PreviousPlan } from "@shared/behavior/outcomeReportSchemas";
import { patternPlainName, type DetectedPattern } from "@shared/behavior/patternTaxonomy";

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
  /** D1: set when a plan replace removed the item this report was about. */
  previousPlan?: PreviousPlan | null;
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
  /** D1: the newest report about this idea from a previous plan, shown as a suggestion only. */
  previousPlanSuggestion: GuidanceReport | null;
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
    (r) =>
      r.carePlanItemId === item.id ||
      (r.carePlanItemId === null && !r.previousPlan && r.interventionId === item.interventionId),
  );
  return newest(mine, (r) => r.reportedAt);
}

/** D1: the newest report about this idea that came from a previous plan, or null. A suggestion, never a report here. */
export function previousPlanSuggestionFor(interventionId: string | null, reports: readonly GuidanceReport[]): GuidanceReport | null {
  if (!interventionId) return null;
  return newest(
    reports.filter((r) => r.previousPlan && r.interventionId === interventionId),
    (r) => r.reportedAt,
  );
}

/** Goals of a previous plan listed by name before "and N more". */
export const PREVIOUS_PLAN_GOALS_SHOWN = 5;

function shortDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = parseISO(iso);
  return Number.isNaN(date.getTime()) ? null : format(date, "EEE, MMM d");
}

/**
 * D1: the words for a report from a previous plan. It says so, and names that plan by its goals (a plan has no name of
 * its own). With no replace record left, `plan` is null.
 */
export function previousPlanCopy(report: GuidanceReport): { heading: string; said: string; plan: string | null } {
  const when = shortDate(report.reportedAt);
  const said = `You said: ${CAREGIVER_OUTCOME_REPORT_LABELS[report.report]}${when ? ` (${when})` : ""}`;
  const replacedOn = shortDate(report.previousPlan?.replacedAt ?? null);
  const goals = (report.previousPlan?.goals ?? []).map(currentGoalText);
  if (!replacedOn || goals.length === 0) return { heading: "From a previous plan", said, plan: null };
  const listed = goals.slice(0, PREVIOUS_PLAN_GOALS_SHOWN);
  const more = goals.length - listed.length;
  const had = more > 0 ? `${listed.join("; ")}; and ${more} more` : listed.join("; ");
  return { heading: "From a previous plan", said, plan: `That plan was replaced on ${replacedOn}. It had: ${had}.` };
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
      previousPlanSuggestion: previousPlanSuggestionFor(id, input.reports),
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
    return "No reviewed suggestions are available yet. You can still log moments and use your care plan.";
  }
  if (state.allInPlan) return "Everything we'd suggest right now is already in your plan.";
  if (state.hasPatterns) {
    return "We've noticed some patterns, but there's nothing new to suggest right now. Keep logging moments, and suggestions will update as we learn more.";
  }
  return "Not enough observations yet. Log a few moments (what happened before, what your child did, and what happened after), and suggestions will appear here.";
}

/**
 * GUIDE-1 (owner, 2026-12-24): "Why we suggest this" is the engine's own sentence for each detected pattern that
 * triggered the idea. A triggering pattern missing from the response (older data) falls back to its plain name, never
 * its id. The final full stop is dropped because the lines are joined with "; ".
 */
export function whyLines(
  triggeredByPatterns: readonly string[],
  patterns: readonly Pick<DetectedPattern, "patternId" | "summary">[] | undefined,
): string[] {
  const lines = [...new Set(triggeredByPatterns)].flatMap((id) => {
    const summaries = (patterns ?? []).filter((p) => p.patternId === id).map((p) => p.summary.trim().replace(/\.$/, ""));
    return summaries.length > 0 ? summaries : [patternPlainName(id)];
  });
  return [...new Set(lines)];
}
