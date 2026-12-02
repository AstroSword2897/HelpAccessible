/**
 * Consolidation package 4: what the "This week" section's buttons do (add ideas to the plan, Done, How did it go?),
 * with the same toasts and cooldowns Overview used. Done on a plan item sends its carePlanItemId, so the completion is
 * recorded against the right item. A report is not a Done: it never touches recommendations or outcomes.
 */
import { format } from "date-fns";
import { CAREGIVER_OUTCOME_REPORT_LABELS, type CaregiverOutcomeReport } from "@shared/behavior/feedbackContract";
import type { InterventionId } from "@shared/behavior/interventionCatalog";
import { useActionCooldown } from "@/hooks/use-action-cooldown";
import { useApplyCarePlanRecommendations, useCompleteIntervention } from "@/hooks/use-behavior-phase3";
import { useReportOutcome } from "@/hooks/use-outcome-reports";
import { useToast } from "@/hooks/use-toast";

const COOLDOWN_MS = 1000;

export function useGuidanceActions(childId: number | null) {
  const { toast } = useToast();
  const applyCooldown = useActionCooldown(COOLDOWN_MS);
  const completeCooldown = useActionCooldown(COOLDOWN_MS);
  const applyRecommendations = useApplyCarePlanRecommendations();
  const completeIntervention = useCompleteIntervention();
  const reportOutcome = useReportOutcome();

  const applyIdeas = (ids: readonly string[]) =>
    applyCooldown.trigger(() => {
      if (childId == null || ids.length === 0) return;
      applyRecommendations.mutate(
        { childId, interventionIds: [...ids] as InterventionId[] },
        {
          onSuccess: (data) => {
            const n = data.inserted.length;
            const skipped = data.skipped.length;
            const held = data.skipped.filter((s) => s.reason === "gate_refused").length;
            const heldNote = held > 0 ? ` ${held} on hold by the safety check.` : "";
            toast({
              title: n > 0 ? "Added to care plan" : "Care plan unchanged",
              description:
                n > 0
                  ? `${n} goal(s) added${skipped > 0 ? `; ${skipped} not added.` : "."}${heldNote}`
                  : skipped > 0
                    ? `Nothing new to add: already in your plan, recently done, or on hold.${heldNote}`
                    : "No new goals to add.",
            });
          },
          onError: (e) => toast({ title: "Could not update care plan", description: e.message, variant: "destructive" }),
        },
      );
    });

  const completeIdea = (interventionId: string, carePlanItemId?: number) =>
    completeCooldown.trigger(() => {
      if (childId == null) return;
      completeIntervention.mutate(
        { childId, interventionId, ...(carePlanItemId !== undefined ? { carePlanItemId } : {}) },
        {
          onSuccess: (data) =>
            toast({
              title: data.isDuplicate ? "Already marked done" : "Marked done",
              description: data.cooldownExpiresAt
                ? `We won't suggest this again until ${format(new Date(data.cooldownExpiresAt), "EEE, MMM d")}.`
                : "Your suggestions update the next time this page loads.",
            }),
          onError: (e) => toast({ title: "Could not log completion", description: e.message, variant: "destructive" }),
        },
      );
    });

  const report = (interventionId: string, carePlanItemId: number | undefined, value: CaregiverOutcomeReport) => {
    if (childId == null) return;
    reportOutcome.mutate(
      { childId, interventionId: interventionId as InterventionId, report: value, ...(carePlanItemId !== undefined ? { carePlanItemId } : {}) },
      {
        onSuccess: () => toast({ title: "Thanks, noted", description: `You said: ${CAREGIVER_OUTCOME_REPORT_LABELS[value]}.` }),
        onError: (e) => toast({ title: "Could not save that", description: e.message, variant: "destructive" }),
      },
    );
  };

  return {
    applyIdeas,
    completeIdea,
    report,
    applyPending: applyRecommendations.isPending,
    applyDisabled: applyRecommendations.isPending || applyCooldown.coolingDown || childId == null,
    doneDisabled: completeIntervention.isPending || completeCooldown.coolingDown || childId == null,
    planPending: completeIntervention.isPending || completeCooldown.coolingDown || reportOutcome.isPending || childId == null,
  };
}
