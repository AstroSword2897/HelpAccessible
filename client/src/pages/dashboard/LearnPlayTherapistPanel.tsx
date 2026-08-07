import { useMemo, useState } from "react";
import {
  computeDCS,
  computeGR,
  computeLPI,
  computeSDI,
  exceedsMdc,
  isMismatch,
  mockSnapshotsForChild,
  asComplexityLevel,
  demoGameOnlyTrial,
  type ComplexityLevel,
} from "@shared/learn-and-play";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import {
  ClinicalTelemetryPanel,
  MismatchGuardBanner,
} from "@/components/learn-and-play/ClinicalTelemetryPanel";
import { useActiveChild } from "@/hooks/use-active-child";
import { trackLapEvent } from "@/lib/learn-and-play/analytics";

export default function LearnPlayTherapistPanel() {
  const { activeChildId } = useActiveChild();
  const [planned, setPlanned] = useState<ComplexityLevel>(4);

  const snaps = useMemo(
    () => (activeChildId ? mockSnapshotsForChild(activeChildId) : []),
    [activeChildId],
  );
  const independent = snaps[0]?.independentLevel ?? (2 as ComplexityLevel);
  const suggestedAdjust = asComplexityLevel(Math.min(5, independent + 1));

  const indices = useMemo(() => {
    const emptyTrials = [] as Parameters<typeof computeSDI>[0];
    const demoTrials = [demoGameOnlyTrial(activeChildId ?? 1)];
    return {
      sdi: computeSDI(emptyTrials),
      lpi: computeLPI(emptyTrials),
      /** Demo: single game context → DCS insufficient_data (never invent a score). */
      dcs: computeDCS(demoTrials),
      gr: computeGR(2, 3),
    };
  }, [activeChildId]);

  const grOk = exceedsMdc(indices.gr);

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <h1 className="text-2xl font-semibold">Learn &amp; Play — Therapist</h1>
        {isMismatch(planned, independent) ? (
          <MismatchGuardBanner
            planned={planned}
            independent={independent}
            criterionIds={["C4"]}
            onAdjust={() => setPlanned(suggestedAdjust)}
            onProceed={async (reason) => {
              trackLapEvent("mismatch_override", { reason, planned, independent });
              await fetch("/api/learn-and-play/mismatch-override", {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  childId: activeChildId,
                  planned,
                  independent,
                  reason,
                  criterionIds: ["C4"],
                }),
              });
            }}
          />
        ) : null}
        <label className="text-sm">
          Planned level{" "}
          <input
            type="number"
            min={1}
            max={5}
            value={planned}
            onChange={(e) => setPlanned(asComplexityLevel(Number(e.target.value)))}
            className="rounded border px-2 py-1"
          />
        </label>
        <p className="text-xs text-slate-500">
          Adjust sets planned to L{suggestedAdjust} (independent + 1, capped at 5).
        </p>
        <ClinicalTelemetryPanel indices={indices} />
        {grOk ? (
          <p className="text-sm text-emerald-700">Biggest win eligible (exceeds MDC).</p>
        ) : (
          <p className="text-sm text-slate-500">Biggest win suppressed (below MDC).</p>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" />
          Double-scoring calibration mode
        </label>
      </div>
    </DashboardLayout>
  );
}
