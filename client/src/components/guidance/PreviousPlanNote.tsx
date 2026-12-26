/**
 * D1 (docs/backlog/D1-previous-plan-report-suggestions.md): a report about an item from a replaced plan, held as a
 * suggestion. It says it came from a previous plan and names that plan by its goals. It changes nothing on its own.
 */
import { History } from "lucide-react";
import { previousPlanCopy, type GuidanceReport } from "@/lib/caregiverGuidance";

export function PreviousPlanNote({ report }: { report: GuidanceReport }) {
  const copy = previousPlanCopy(report);
  return (
    <aside role="note" aria-label={copy.heading} className="rounded-lg border border-dashed border-border bg-muted/30 p-3 space-y-1">
      <p className="type-label inline-flex items-center gap-1">
        <History className="h-3.5 w-3.5" aria-hidden />
        {copy.heading}
      </p>
      <p className="type-body">{copy.said}</p>
      {copy.plan ? <p className="type-support">{copy.plan}</p> : null}
    </aside>
  );
}
