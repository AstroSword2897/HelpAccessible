/**
 * Consolidation package 4 (docs/behavior/CAREGIVER_GUIDANCE.md §1): the one place on Overview that tells a caregiver
 * what we've seen and what to do. Four parts, always in this order; each part is its own component.
 */
import { MedicalNotice } from "@/components/legal/MedicalNotice";
import type { ReactNode } from "react";

export const GUIDANCE_PARTS = ["What we've seen", "In your plan", "Needs review", "What to do next"] as const;

export function CaregiverGuidance({ observed, plan, review, next }: { observed: ReactNode; plan: ReactNode; review: ReactNode; next: ReactNode }) {
  const bodies = [observed, plan, review, next];
  return (
    <section aria-labelledby="guidance-heading" className="mb-8 rounded-2xl border border-border/60 bg-card p-6 shadow-sm">
      <h2 id="guidance-heading" className="text-lg font-semibold text-foreground">
        This week
      </h2>
      <div className="mt-1">
        <MedicalNotice variant="component" component="guidance" />
      </div>
      <div className="mt-4 space-y-6">
        {GUIDANCE_PARTS.map((title, i) => (
          <div key={title}>
            <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
            <div className="mt-3">{bodies[i]}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
