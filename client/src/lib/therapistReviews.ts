/**
 * Package 5 (docs/behavior/REPORTING_AND_REVIEW.md §1.3): which reviews the caregiver still has to decide on, and
 * whether a plan item already has an open request (so "Ask your therapist" isn't offered twice).
 */
import type { TherapistReview } from "@shared/behavior/therapistReviewContract";

/** Reviewed rows without a caregiver decision, newest first: they sit in "Needs review". */
export function awaitingDecision(reviews: readonly TherapistReview[]): TherapistReview[] {
  return reviews
    .filter((r) => r.status === "reviewed" && r.decision === null)
    .sort((a, b) => Date.parse(b.reviewedAt ?? b.createdAt) - Date.parse(a.reviewedAt ?? a.createdAt));
}

/** The open request about this plan item, if any. */
export function openRequestFor(item: { id: number }, reviews: readonly TherapistReview[]): TherapistReview | undefined {
  return reviews.find((r) => r.status === "requested" && r.carePlanItemId === item.id);
}

/** Open requests from the caregiver, oldest first: what the therapist dashboard lists to answer. */
export function openRequests(reviews: readonly TherapistReview[]): TherapistReview[] {
  return reviews.filter((r) => r.status === "requested").sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}
