import { useMemo, useState } from "react";
import {
  computeDCS,
  computeGR,
  computeLPI,
  computeSDI,
  exceedsMdc,
  isMismatch,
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

  const independent = 1 as ComplexityLevel;
  const suggestedAdjust = asComplexityLevel(Math.min(5, independent + 1));

  const indices = useMemo(() => {
    const emptyTrials = [] as Parameters<typeof computeSDI>[0];
    const demoTrials = [demoGameOnlyTrial(activeChildId ?? 1)];
    return {
      sdi: computeSDI(emptyTrials),
      lpi: computeLPI(emptyTrials),
      /** Demo: single game context → DCS insufficient_data (never invent a score). */
      dcs: computeDCS(demoTrials),
      gr: computeGR(null, null),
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
        <p className="max-w-prose type-support">
          Adjust sets the planned level to L{suggestedAdjust}: one above their independent level, up to 5.
        </p>
        <ClinicalTelemetryPanel indices={indices} />
        {grOk ? (
          <p className="type-body text-emerald-700">Growth is big enough to show as a biggest win (above the minimal detectable change).</p>
        ) : (
          <p className="type-support">Growth is too small to show as a biggest win (below the minimal detectable change).</p>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" />
          Double-scoring calibration mode
        </label>
      </div>
    </DashboardLayout>
  );
}
