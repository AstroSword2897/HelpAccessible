/**
 * Package 5 (F-06): what the assessment recommends, what the tablet uses, and whether the recommendation is applied.
 * Shown wherever the recommended complexity appears, so a failed profile update reads "Not applied", never "used".
 */
import { APPLICATION_STATUS_LABELS, applicationStatus } from "@/lib/assessmentApplication";

export function AppliedSetting({
  recommended,
  applied,
  applying = false,
  onApply,
}: {
  recommended: number;
  applied: number | null | undefined;
  applying?: boolean;
  /** Offered only when not applied; the caregiver applies, nothing is copied silently. */
  onApply?: () => void;
}) {
  const status = applicationStatus(recommended, applied, applying);
  return (
    <div role="group" aria-label="Tablet complexity" className="rounded-xl border border-border/60 bg-muted/30 p-4 text-sm">
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted-foreground">Assessment recommends</dt>
          <dd className="font-semibold">Level {recommended}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Tablet uses</dt>
          <dd className="font-semibold">{applied == null ? "Not set" : `Level ${applied}`}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Status</dt>
          <dd className="font-semibold" aria-live="polite">
            {APPLICATION_STATUS_LABELS[status]}
          </dd>
        </div>
      </dl>
      {status === "not_applied" && onApply ? (
        <button
          type="button"
          onClick={onApply}
          className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary"
        >
          Apply Level {recommended} to the tablet
        </button>
      ) : null}
    </div>
  );
}
