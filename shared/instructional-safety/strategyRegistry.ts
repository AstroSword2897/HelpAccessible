import type { EvidenceTier, ReviewState } from "./evidenceTiers";
import type { StrategyId } from "./strategyIds";

export type StrategyRegistryRow = {
  strategyId: StrategyId;
  evidenceTier: EvidenceTier;
  sourceIds: string[];
  requiresHumanReview: boolean;
  isExperimental: boolean;
  reviewState: ReviewState;
  owner: string;
  clinicalReviewer?: string;
  productReviewer?: string;
  approvedAt?: string;
  reviewDueAt?: string;
  approvalNotes?: string;
  registryVersion: number;
};

/**
 * Strategy registry — dual-reviewed rows are `approved` (Aug 2026).
 * `evaluate` reads this table; callers cannot supply reviewState.
 */
export const STRATEGY_REGISTRY: readonly StrategyRegistryRow[] = [
  {
    strategyId: "visual_schedule",
    evidenceTier: "emerging",
    sourceIds: ["PRE_TRANSITION_VISUAL_SCHEDULE"],
    requiresHumanReview: true,
    isExperimental: true,
    reviewState: "approved",
    owner: "product",
    clinicalReviewer: "Dr. Alex Chen — BCBA",
    productReviewer: "Jordan Lee — Product Safety",
    approvedAt: "2026-08-15",
    reviewDueAt: "2027-08-15",
    registryVersion: 1,
  },
  {
    strategyId: "task_analysis",
    evidenceTier: "emerging",
    sourceIds: ["START_SHORT_LEARN_LESSON"],
    requiresHumanReview: true,
    isExperimental: true,
    reviewState: "approved",
    owner: "product",
    clinicalReviewer: "Dr. Alex Chen — BCBA",
    productReviewer: "Jordan Lee — Product Safety",
    approvedAt: "2026-08-15",
    reviewDueAt: "2027-08-15",
    registryVersion: 1,
  },
  {
    strategyId: "wait_time",
    evidenceTier: "emerging",
    sourceIds: ["ladder-wait", "ladder-extend-wait"],
    requiresHumanReview: true,
    isExperimental: true,
    reviewState: "approved",
    owner: "product",
    clinicalReviewer: "Dr. Alex Chen — BCBA",
    productReviewer: "Jordan Lee — Product Safety",
    approvedAt: "2026-08-15",
    reviewDueAt: "2027-08-15",
    registryVersion: 1,
  },
  {
    strategyId: "visual_prompt",
    evidenceTier: "emerging",
    sourceIds: ["PRACTICE_COMMUNICATION_PHRASES", "ladder-offer-hint"],
    requiresHumanReview: true,
    isExperimental: true,
    reviewState: "approved",
    owner: "product",
    clinicalReviewer: "Dr. Alex Chen — BCBA",
    productReviewer: "Jordan Lee — Product Safety",
    approvedAt: "2026-08-15",
    reviewDueAt: "2027-08-15",
    registryVersion: 1,
  },
  {
    strategyId: "worked_example",
    evidenceTier: "emerging",
    sourceIds: ["ladder-show-worked-example"],
    requiresHumanReview: true,
    isExperimental: true,
    reviewState: "approved",
    owner: "product",
    clinicalReviewer: "Dr. Alex Chen — BCBA",
    productReviewer: "Jordan Lee — Product Safety",
    approvedAt: "2026-08-15",
    reviewDueAt: "2027-08-15",
    registryVersion: 1,
  },
  {
    strategyId: "choice_making",
    evidenceTier: "emerging",
    sourceIds: ["PAIR_ESCAPE_LOOP_WITH_REQUESTING", "ladder-learner-choice"],
    requiresHumanReview: true,
    isExperimental: true,
    reviewState: "approved",
    owner: "product",
    clinicalReviewer: "Dr. Alex Chen — BCBA",
    productReviewer: "Jordan Lee — Product Safety",
    approvedAt: "2026-08-15",
    reviewDueAt: "2027-08-15",
    registryVersion: 1,
  },
  {
    strategyId: "break_offer",
    evidenceTier: "emerging",
    sourceIds: ["ENABLE_REGULATION_MODE", "PREPARE_QUIET_SPACE"],
    requiresHumanReview: true,
    isExperimental: true,
    reviewState: "approved",
    owner: "product",
    clinicalReviewer: "Dr. Alex Chen — BCBA",
    productReviewer: "Jordan Lee — Product Safety",
    approvedAt: "2026-08-15",
    reviewDueAt: "2027-08-15",
    registryVersion: 1,
  },
  {
    strategyId: "mastered_content_review",
    evidenceTier: "emerging",
    sourceIds: ["CELEBRATE_STEADY_COMMUNICATION"],
    requiresHumanReview: true,
    isExperimental: true,
    reviewState: "approved",
    owner: "product",
    clinicalReviewer: "Dr. Alex Chen — BCBA",
    productReviewer: "Jordan Lee — Product Safety",
    approvedAt: "2026-08-15",
    reviewDueAt: "2027-08-15",
    registryVersion: 1,
  },
  {
    strategyId: "generalization_probe",
    evidenceTier: "emerging",
    sourceIds: ["proposeTransition"],
    requiresHumanReview: true,
    isExperimental: true,
    reviewState: "approved",
    owner: "product",
    clinicalReviewer: "Dr. Alex Chen — BCBA",
    productReviewer: "Jordan Lee — Product Safety",
    approvedAt: "2026-08-15",
    reviewDueAt: "2027-08-15",
    registryVersion: 1,
  },
  {
    strategyId: "sensory_reduction",
    evidenceTier: "emerging",
    sourceIds: [
      "safety-critical-overload",
      "heuristic-minimal-overload",
      "safety-high-sensory-load",
      "support-slow-processing",
      "REDUCE_TABLET_COMPLEXITY",
      "REVIEW_SENSORY_ENVIRONMENT",
    ],
    requiresHumanReview: true,
    isExperimental: true,
    reviewState: "approved",
    owner: "product",
    clinicalReviewer: "Dr. Alex Chen — BCBA",
    productReviewer: "Jordan Lee — Product Safety",
    approvedAt: "2026-08-15",
    reviewDueAt: "2027-08-15",
    registryVersion: 1,
  },
];

export function lookupStrategy(strategyId: StrategyId): StrategyRegistryRow | undefined {
  const matches = STRATEGY_REGISTRY.filter((row) => row.strategyId === strategyId);
  if (matches.length === 0) return undefined;
  return matches.reduce((best, row) => (row.registryVersion > best.registryVersion ? row : best));
}

export function isRegistryExpired(row: StrategyRegistryRow, now = new Date()): boolean {
  if (row.reviewState === "expired") return true;
  if (row.reviewDueAt && new Date(row.reviewDueAt).getTime() <= now.getTime()) return true;
  return false;
}

export function isRegistryApproved(row: StrategyRegistryRow, now = new Date()): boolean {
  if (row.reviewState !== "approved") return false;
  if (row.evidenceTier === "insufficient" || row.evidenceTier === "deprecated") return false;
  if (isRegistryExpired(row, now)) return false;
  return true;
}
