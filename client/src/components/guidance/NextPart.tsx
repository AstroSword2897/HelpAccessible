/**
 * "What to do next" (package 4): only BLM recommendations behind the safety gate, and only ideas not already in the
 * plan (those live in "In your plan"). "Add to care plan" adopts exactly the ideas listed here.
 */
import { RECOMMENDATION_DISCLOSURE } from "@/lib/recommendationDisclosure";
import { RecommendationCard } from "@/components/behavior/RecommendationCard";
import type { RankedIntervention } from "@shared/behavior/interventionRules";
import type { EvidenceAnnotation } from "@shared/rag/evidence";
import type { GuidanceReport } from "@/lib/caregiverGuidance";
import { PreviousPlanNote } from "./PreviousPlanNote";

export type NextPartProps = {
  /** The ideas listed (already limited to the ones shown). */
  ideas: readonly RankedIntervention[];
  evidenceFor: (interventionId: string) => EvidenceAnnotation | undefined;
  /** D1: a report about this idea from a previous plan, shown on its card as a suggestion. */
  previousPlanFor?: (interventionId: string) => GuidanceReport | null;
  ideasDone: string | null;
  suppressedCount: number;
  emptyMessage: string;
  onApply: () => void;
  applyDisabled: boolean;
  applyPending: boolean;
  onDone: (rec: RankedIntervention) => void;
  doneDisabled: boolean;
  /** GUIDE-2: the sentence built from what was logged for this idea, or null for the catalog's. */
  actionFor?: (rec: RankedIntervention) => string | null;
};

function restingNote(count: number): string | null {
  if (count === 0) return null;
  return count === 1
    ? "One idea is resting for now: it was tried recently, or it isn't a good fit at the moment."
    : `${count} ideas are resting for now: they were tried recently, or aren't a good fit at the moment.`;
}

export function NextPart(props: NextPartProps) {
  const resting = restingNote(props.suppressedCount);
  if (props.ideas.length === 0) {
    return (
      <div className="space-y-2" role="status">
        <p className="type-support max-w-prose">{props.emptyMessage}</p>
        {resting ? <p className="type-support max-w-prose">{resting}</p> : null}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <p className="type-support max-w-prose">{RECOMMENDATION_DISCLOSURE}</p>
          {/* Owner decision 2026-10-27: a sentence about the ideas shown, not "7-day adherence: N%". */}
          {props.ideasDone ? <p className="mt-2 type-body">{props.ideasDone}</p> : null}
        </div>
        <button
          type="button"
          disabled={props.applyDisabled}
          onClick={props.onApply}
          className="inline-flex shrink-0 items-center justify-center rounded-xl border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary disabled:opacity-50"
        >
          {props.applyPending ? "Adding…" : "Add to care plan"}
        </button>
      </div>
      <ul className="space-y-3">
        {props.ideas.map((rec) => {
          const previous = props.previousPlanFor?.(rec.interventionId) ?? null;
          return (
            <RecommendationCard
              key={rec.interventionId}
              rec={rec}
              evidence={props.evidenceFor(rec.interventionId)}
              doneDisabled={props.doneDisabled}
              onDone={() => props.onDone(rec)}
              note={previous ? <PreviousPlanNote report={previous} /> : undefined}
              action={props.actionFor?.(rec)}
            />
          );
        })}
      </ul>
      {resting ? <p className="type-support max-w-prose">{resting}</p> : null}
    </div>
  );
}
