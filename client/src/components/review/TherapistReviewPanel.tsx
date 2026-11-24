/**
 * Package 5: the therapist's side of the review channel. Open requests from the caregiver, a form to send a review
 * (a finding, an optional idea and a note), and past reviews with the caregiver's decision. Read-only otherwise: the
 * therapist cannot edit the plan; the caregiver decides.
 */
import { useState } from "react";
import {
  MAX_REVIEW_NOTE_CHARS,
  THERAPIST_REVIEW_FINDING_LABELS,
  THERAPIST_REVIEW_FINDINGS,
  type TherapistReview,
  type TherapistReviewFinding,
} from "@shared/behavior/therapistReviewContract";
import { INTERVENTION_CATALOG, type InterventionId } from "@shared/behavior/interventionCatalog";
import { useSubmitTherapistReview, useTherapistReviews, type TherapistReviewInput } from "@/hooks/use-therapist-reviews";
import { openRequests } from "@/lib/therapistReviews";
import { ReviewCard, reviewTopic } from "./ReviewCard";

export type ReviewablePlanItem = { id: number; interventionId: string | null; goalText: string };

export function TherapistReviewForm({
  request,
  planItems,
  pending,
  error,
  onSubmit,
}: {
  /** Answering this request: its idea stands. */
  request?: TherapistReview;
  planItems: readonly ReviewablePlanItem[];
  pending: boolean;
  error: string | null;
  onSubmit: (input: TherapistReviewInput) => void;
}) {
  const [finding, setFinding] = useState<TherapistReviewFinding | null>(null);
  const [itemId, setItemId] = useState<number | "">("");
  const [note, setNote] = useState("");
  const ideas = planItems.filter((i) => i.interventionId);
  const submit = () => {
    if (!finding) return;
    const item = ideas.find((i) => i.id === itemId);
    onSubmit({
      finding,
      ...(request ? { requestId: request.id } : {}),
      ...(!request && item ? { interventionId: item.interventionId!, carePlanItemId: item.id } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
  };
  return (
    <form
      aria-label={request ? `Answer the request about ${reviewTopic(request)}` : "Send a review"}
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <fieldset>
        <legend className="text-sm font-medium">Finding</legend>
        <div className="mt-2 flex flex-wrap gap-3">
          {THERAPIST_REVIEW_FINDINGS.map((f) => (
            <label key={f} className="inline-flex min-h-11 items-center gap-2 text-sm">
              <input type="radio" name="finding" value={f} checked={finding === f} onChange={() => setFinding(f)} />
              {THERAPIST_REVIEW_FINDING_LABELS[f]}
            </label>
          ))}
        </div>
      </fieldset>
      {!request ? (
        <label className="block text-sm">
          <span className="font-medium">About</span>
          <select
            className="mt-1 w-full max-w-md rounded-xl border border-border bg-card px-3 py-2"
            value={itemId}
            onChange={(e) => setItemId(e.target.value === "" ? "" : Number(e.target.value))}
          >
            <option value="">The plan in general</option>
            {ideas.map((i) => (
              <option key={i.id} value={i.id}>
                {INTERVENTION_CATALOG[i.interventionId as InterventionId]?.title ?? i.goalText}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="block text-sm">
        <span className="font-medium">Note for the caregiver (optional)</span>
        <textarea
          className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2"
          rows={3}
          maxLength={MAX_REVIEW_NOTE_CHARS}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={!finding || pending}
        className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
      >
        {pending ? "Sending…" : "Send review"}
      </button>
    </form>
  );
}

export function TherapistReviewPanel({ childId, planItems }: { childId: number; planItems: readonly ReviewablePlanItem[] }) {
  const { data } = useTherapistReviews(childId);
  const submit = useSubmitTherapistReview(childId);
  const [answering, setAnswering] = useState<number | null>(null);
  /** Bumped after each sent review so the form starts empty (no accidental second send of the same review). */
  const [sent, setSent] = useState(0);
  const reviews = data?.reviews ?? [];
  const requests = openRequests(reviews);
  const past = reviews.filter((r) => r.status === "reviewed");
  const request = requests.find((r) => r.id === answering);
  const send = (input: TherapistReviewInput) =>
    submit.mutate(input, {
      onSuccess: () => {
        setAnswering(null);
        setSent((n) => n + 1);
      },
    });
  return (
    <section aria-labelledby="reviews-heading" className="rounded-2xl border border-border bg-card p-6">
      <h3 id="reviews-heading" className="font-semibold">
        Reviews for the caregiver
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">The caregiver decides; a review never changes their plan.</p>
      {requests.length > 0 ? (
        <div className="mt-4">
          <h4 className="text-sm font-medium">Asked by the caregiver</h4>
          <ul className="mt-2 space-y-2">
            {requests.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 text-sm">
                <span>{reviewTopic(r)}</span>
                <button type="button" onClick={() => setAnswering(r.id)} className="min-h-11 rounded-xl border border-border px-3 py-2 text-sm">
                  Answer
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="mt-4">
        <TherapistReviewForm
          key={`${request?.id ?? "new"}-${sent}`}
          request={request}
          planItems={planItems}
          pending={submit.isPending}
          error={submit.error ? submit.error.message : null}
          onSubmit={send}
        />
      </div>
      {past.length > 0 ? (
        <ul className="mt-6 space-y-3">
          {past.map((r) => (
            <ReviewCard key={r.id} review={r} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
