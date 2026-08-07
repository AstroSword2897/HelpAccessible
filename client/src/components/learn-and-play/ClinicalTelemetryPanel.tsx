import type { IndexResult, RubricCriterionId } from "@shared/learn-and-play";
import { RUBRIC_CRITERIA } from "@shared/learn-and-play";

interface ClinicalTelemetryPanelProps {
  indices: Record<string, IndexResult>;
}

/** Consumes shared scoring IndexResult only — no client-side formulas. */
export function ClinicalTelemetryPanel({ indices }: ClinicalTelemetryPanelProps) {
  return (
    <section className="rounded-xl border bg-white p-4" aria-label="Clinical telemetry">
      <h2 className="text-lg font-semibold">Clinical telemetry</h2>
      <ul className="mt-3 space-y-2 text-sm">
        {Object.entries(indices).map(([name, result]) => (
          <li key={name} className="flex justify-between gap-3 border-b py-1">
            <span className="font-medium uppercase">{name}</span>
            {result.status === "ok" ? (
              <span>
                {result.value}
                {result.unit === "0-100" ? "/100" : ""}
              </span>
            ) : (
              <span className="text-amber-700">
                Insufficient data{result.reason ? ` (${result.reason})` : ""}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

interface MismatchGuardBannerProps {
  planned: number;
  independent: number;
  criterionIds: RubricCriterionId[];
  onAdjust: () => void;
  onProceed: (reason: string) => void;
}

export function MismatchGuardBanner({
  planned,
  independent,
  criterionIds,
  onAdjust,
  onProceed,
}: MismatchGuardBannerProps) {
  return (
    <div className="rounded-lg border border-rose-300 bg-rose-50 p-4 text-rose-950" role="alert">
      <p className="font-semibold">
        Mismatch: current independent = L{independent}, planned = L{planned}
      </p>
      {criterionIds.length > 0 ? (
        <p className="mt-1 text-sm">
          Criteria:{" "}
          {criterionIds.map((id) => `${id} ${RUBRIC_CRITERIA[id].name}`).join(", ")}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="rounded bg-slate-800 px-3 py-1.5 text-sm text-white" onClick={onAdjust}>
          Adjust to L{independent + 1}
        </button>
        <button
          type="button"
          className="rounded border border-rose-400 px-3 py-1.5 text-sm"
          onClick={() => {
            const reason = window.prompt("Reason for proceeding (min 8 characters)");
            if (!reason || reason.trim().length < 8) {
              window.alert("A reason of at least 8 characters is required.");
              return;
            }
            onProceed(reason.trim());
          }}
        >
          Proceed anyway (log reason)
        </button>
      </div>
    </div>
  );
}
