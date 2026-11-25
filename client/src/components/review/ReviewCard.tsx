/**
 * Package 5: one therapist review. The caregiver sees the finding and note and records a decision (a record only: the
 * plan changes only if they change it); the therapist sees the same review and the caregiver's decision.
 */
import { MedicalNotice } from "@/components/legal/MedicalNotice";
import { format, parseISO } from "date-fns";
import { Stethoscope } from "lucide-react";
import {
  CAREGIVER_REVIEW_DECISION_LABELS,
  CAREGIVER_REVIEW_DECISIONS,
  THERAPIST_REVIEW_FINDING_LABELS,
  type CaregiverReviewDecision,
  type TherapistReview,
} from "@shared/behavior/therapistReviewContract";
import { INTERVENTION_CATALOG, type InterventionId } from "@shared/behavior/interventionCatalog";

const day = (iso: string | null) => (iso ? format(parseISO(iso), "EEE, MMM d") : null);

export function reviewTopic(review: Pick<TherapistReview, "interventionId">): string {
  return review.interventionId ? INTERVENTION_CATALOG[review.interventionId as InterventionId]?.title ?? "an idea" : "your plan in general";
}

export function ReviewCard({
  review,
  onDecide,
  pending = false,
}: {
  review: TherapistReview;
  /** Caregiver only: shows the decision buttons. */
  onDecide?: (decision: CaregiverReviewDecision) => void;
  pending?: boolean;
}) {
  const finding = review.finding ? THERAPIST_REVIEW_FINDING_LABELS[review.finding] : null;
  return (
    <li className="rounded-xl border border-border/60 bg-card/80 p-4" aria-label={`Therapist review: ${reviewTopic(review)}`}>
      <p className="flex items-center gap-2 text-sm font-medium text-foreground">
        <Stethoscope className="h-4 w-4 text-primary" aria-hidden />
        Therapist review of {reviewTopic(review)}
        {finding ? `: ${finding}` : ""}
      </p>
      {review.note ? <p className="mt-2 whitespace-pre-wrap text-sm text-foreground">{review.note}</p> : null}
      <p className="mt-1 text-xs text-muted-foreground">
        {day(review.reviewedAt) ? `Reviewed ${day(review.reviewedAt)}` : null}
        {review.decision ? ` · Caregiver: ${CAREGIVER_REVIEW_DECISION_LABELS[review.decision]}` : null}
      </p>
      {onDecide ? (
        <div role="group" aria-label="Your decision" className="mt-3 space-y-2">
          <p className="text-xs text-muted-foreground">Your plan only changes if you change it.</p>
          <MedicalNotice variant="component" component="therapistReview" />
          <div className="flex flex-wrap gap-2">
            {CAREGIVER_REVIEW_DECISIONS.map((decision) => (
              <button
                key={decision}
                type="button"
                aria-disabled={pending}
                onClick={() => {
                  if (!pending) onDecide(decision);
                }}
                className="min-h-11 rounded-full border border-border px-4 py-2 text-sm font-medium text-foreground aria-disabled:opacity-50"
              >
                {CAREGIVER_REVIEW_DECISION_LABELS[decision]}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </li>
  );
}
