/**
 * The medical-professional notice (docs/legal/MEDICAL_NOTICE_AND_DELETION.md §1.1). `full` is the page footer and the
 * onboarding note; `component` is the one line shown with a clinical-adjacent component. Copy: shared/legal/medicalNotice.ts.
 */
import { Info } from "lucide-react";
import { COMPONENT_NOTICES, MEDICAL_NOTICE_FULL, type ComponentNotice } from "@shared/legal/medicalNotice";

export function MedicalNotice({ variant = "full", component }: { variant?: "full"; component?: undefined } | { variant: "component"; component: ComponentNotice }) {
  if (variant === "component" && component) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground" data-medical-notice={component}>
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>{COMPONENT_NOTICES[component]}</span>
      </p>
    );
  }
  return (
    <aside aria-label="Medical notice" className="space-y-1.5 text-xs leading-5 text-muted-foreground">
      {MEDICAL_NOTICE_FULL.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </aside>
  );
}
