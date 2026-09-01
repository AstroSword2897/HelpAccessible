import type { Inference } from "../analytics/types";
import type { ScoredPattern } from "./types";

export function computeClinicianReviewRequired(
  scoredPatterns: readonly ScoredPattern[],
  inferences: readonly Inference[],
): boolean {
  const hasAction = scoredPatterns.some((p) => p.severity === "action");
  const priorityZero = inferences.some((i) => i.priority === 0);
  return hasAction || priorityZero;
}
