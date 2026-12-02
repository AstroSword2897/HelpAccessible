/**
 * "In your plan" and "Needs review" (package 4). Each active plan item appears once: here when all is well, in review
 * when the BLM marks it stalled or the caregiver's latest report asks for another look. "How did it go?" records a
 * caregiver report (ADR-019 §4): stored apart from Done and never read by the BLM.
 */
import { MedicalNotice } from "@/components/legal/MedicalNotice";
import { format, parseISO } from "date-fns";
import { CalendarClock, CheckCircle2, MessageCircle } from "lucide-react";
import { Link } from "wouter";
import {
  CAREGIVER_OUTCOME_REPORT_LABELS,
  caregiverOutcomeReportSchema,
  type CaregiverOutcomeReport,
} from "@shared/behavior/feedbackContract";
import { INTERVENTION_CATALOG, type InterventionId } from "@shared/behavior/interventionCatalog";
import { currentGoalText } from "@shared/behavior/carePlanPatch";
import { BarriersPrompt, RecommendationSources } from "@/components/behavior/RecommendationCard";
import type { EvidenceAnnotation } from "@shared/rag/evidence";
import type { GuidancePlanItem } from "@/lib/caregiverGuidance";
import type { ReactNode } from "react";
import type { CaregiverReviewDecision, TherapistReview } from "@shared/behavior/therapistReviewContract";
import { ReviewCard } from "@/components/review/ReviewCard";

export type PlanItemActions = {
  onDone: (item: GuidancePlanItem) => void;
  onReport: (item: GuidancePlanItem, report: CaregiverOutcomeReport) => void;
  pending: boolean;
  /** Why the BLM suggests the idea and what sources say, while it is still recommended (shown as on its card). */
  detailsFor?: (interventionId: string) => PlanItemDetails | undefined;
};

export type PlanItemDetails = { why: readonly string[]; evidence?: EvidenceAnnotation };

function friendlyDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = parseISO(iso);
  return Number.isNaN(date.getTime()) ? null : format(date, "EEE, MMM d");
}

function titleOf(item: GuidancePlanItem): string | null {
  return item.interventionId ? INTERVENTION_CATALOG[item.interventionId as InterventionId]?.title ?? null : null;
}

function OutcomeReportControl({ item, onReport, pending }: { item: GuidancePlanItem } & Pick<PlanItemActions, "onReport" | "pending">) {
  const current = item.latestReport?.report ?? null;
  return (
    <div role="group" aria-label={`How did it go with ${titleOf(item) ?? "this idea"}?`} className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">How did it go?</p>
      <div className="flex flex-wrap gap-2">
        {caregiverOutcomeReportSchema.options.map((report) => (
          <button
            key={report}
            type="button"
            aria-pressed={current === report}
            // aria-disabled, not disabled: a disabled button drops keyboard focus while the request is in flight.
            aria-disabled={pending}
            onClick={() => {
              if (pending || current === report) return;
              onReport(item, report);
            }}
            className={`min-h-11 rounded-full border px-4 py-2 text-sm font-medium aria-disabled:opacity-50 ${
              current === report ? "border-primary bg-primary/10 text-primary" : "border-border text-foreground"
            }`}
          >
            {CAREGIVER_OUTCOME_REPORT_LABELS[report]}
          </button>
        ))}
      </div>
    </div>
  );
}

function ItemDetails({ details }: { details: PlanItemDetails }) {
  return (
    <div className="space-y-2">
      {details.why.length > 0 ? <p className="text-sm text-foreground">Why we suggest this: {details.why.join("; ")}</p> : null}
      <p className="text-xs text-muted-foreground">Suggested by AuXel's rules from what you've logged.</p>
      <RecommendationSources evidence={details.evidence} />
    </div>
  );
}

function PlanItemCard({ item, onDone, onReport, pending, detailsFor, footer }: { item: GuidancePlanItem; footer?: ReactNode } & PlanItemActions) {
  const title = titleOf(item);
  const details = item.interventionId ? detailsFor?.(item.interventionId) : undefined;
  const nextCheck = friendlyDate(item.reviewDate);
  const lastDone = friendlyDate(item.lastCompletedAt);
  const reported = item.latestReport;
  return (
    <li className="rounded-xl border border-border/60 bg-card/80 p-4" aria-label={title ?? item.goalText}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          {title ? <div className="font-medium text-foreground">{title}</div> : null}
          <p className="text-sm text-foreground">
            {title ? <span className="font-medium">Your goal: </span> : null}
            {currentGoalText(item.goalText)}
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {nextCheck ? (
              <span className="inline-flex items-center gap-1">
                <CalendarClock className="h-3.5 w-3.5" aria-hidden />
                Next check-in: {nextCheck}
              </span>
            ) : null}
            {lastDone ? (
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                Last done: {lastDone}
              </span>
            ) : null}
            <span aria-live="polite" className="inline-flex items-center gap-1">
              {reported ? (
                <>
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                  You said: {CAREGIVER_OUTCOME_REPORT_LABELS[reported.report]}
                  {friendlyDate(reported.reportedAt) ? `, ${friendlyDate(reported.reportedAt)}` : ""}
                </>
              ) : null}
            </span>
          </div>
          {item.reviewReason === "stalled" ? <BarriersPrompt /> : null}
          {details ? <ItemDetails details={details} /> : null}
          {item.interventionId ? <OutcomeReportControl item={item} onReport={onReport} pending={pending} /> : null}
          {footer}
        </div>
        {item.interventionId ? (
          <button
            type="button"
            aria-disabled={pending}
            onClick={() => {
              if (!pending) onDone(item);
            }}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-xl border border-border px-3 py-2 text-sm font-medium text-foreground aria-disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden />
            Done
          </button>
        ) : null}
      </div>
    </li>
  );
}

function PlanItemList({
  items,
  footerFor,
  ...actions
}: { items: readonly GuidancePlanItem[]; footerFor?: (item: GuidancePlanItem) => ReactNode } & PlanItemActions) {
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <PlanItemCard key={item.id} item={item} footer={footerFor?.(item)} {...actions} />
      ))}
    </ul>
  );
}

/** Package 5: the therapist review channel inside "Needs review". */
export type ReviewChannel = {
  /** Reviews the caregiver has not decided on yet. */
  awaiting: readonly TherapistReview[];
  onDecide: (review: TherapistReview, decision: CaregiverReviewDecision) => void;
  /** The open request about a plan item, if any. */
  requestFor: (item: GuidancePlanItem) => TherapistReview | undefined;
  onAsk: (item: GuidancePlanItem) => void;
  pending: boolean;
};

function AskTherapist({ item, channel }: { item: GuidancePlanItem; channel: ReviewChannel }) {
  if (channel.requestFor(item)) {
    return <p className="text-xs text-muted-foreground">Waiting for your therapist.</p>;
  }
  return (
    <button
      type="button"
      aria-disabled={channel.pending}
      onClick={() => {
        if (!channel.pending) channel.onAsk(item);
      }}
      className="inline-flex min-h-11 items-center rounded-xl border border-border px-3 py-2 text-sm font-medium text-foreground aria-disabled:opacity-50"
    >
      Ask your therapist
    </button>
  );
}

export function PlanPart({ items, ...actions }: { items: readonly GuidancePlanItem[] } & PlanItemActions) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing in your plan yet. Ideas you add appear here.</p>;
  }
  return (
    <div className="space-y-3">
      <MedicalNotice variant="component" component="outcomeReports" />
      <PlanItemList items={items} {...actions} />
    </div>
  );
}

export function ReviewPart({
  items,
  complexity,
  channel,
  ...actions
}: {
  items: readonly GuidancePlanItem[];
  complexity: { recommended: number; applied: number } | null;
  channel?: ReviewChannel;
} & PlanItemActions) {
  const awaiting = channel?.awaiting ?? [];
  if (items.length === 0 && !complexity && awaiting.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing needs review right now.</p>;
  }
  return (
    <div className="space-y-3">
      {complexity ? (
        <p className="rounded-xl border border-border/60 bg-muted/30 p-3 text-sm text-foreground">
          The assessment recommends tablet complexity {complexity.recommended}; the tablet is set to {complexity.applied}.{" "}
          <Link href="/dashboard/config" className="font-medium text-primary underline-offset-2 hover:underline">
            Review in Configuration
          </Link>
        </p>
      ) : null}
      {awaiting.length > 0 && channel ? (
        <ul className="space-y-3">
          {awaiting.map((review) => (
            <ReviewCard key={review.id} review={review} pending={channel.pending} onDecide={(d) => channel.onDecide(review, d)} />
          ))}
        </ul>
      ) : null}
      {items.length > 0 ? (
        <PlanItemList items={items} footerFor={channel ? (item) => (item.interventionId ? <AskTherapist item={item} channel={channel} /> : null) : undefined} {...actions} />
      ) : null}
    </div>
  );
}
