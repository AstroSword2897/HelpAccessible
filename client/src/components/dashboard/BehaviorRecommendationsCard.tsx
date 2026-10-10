import { Link } from "wouter";
import { CheckCircle2, ListChecks } from "lucide-react";
import { RECOMMENDATION_DISCLOSURE } from "@/lib/recommendationDisclosure";
import { useBehaviorRecommendations } from "@/hooks/use-behavior-recommendations";
import {
  useApplyCarePlanRecommendations,
  useBehaviorOutcomes,
  useCompleteIntervention,
} from "@/hooks/use-behavior-phase3";
import { useActionCooldown } from "@/hooks/use-action-cooldown";
import { useToast } from "@/hooks/use-toast";

/**
 * "What to do next": the child's ranked behaviour recommendations, with Add to care plan and Done.
 * Shown on Overview and first on Analytics (above the activity logs). Moved here unchanged from
 * Overview so both pages render the same card.
 */
export function BehaviorRecommendationsCard({ activeChildId }: { activeChildId: number | null }) {
  const { data: recommendations } = useBehaviorRecommendations(activeChildId);
  const { data: outcomes } = useBehaviorOutcomes(activeChildId);
  const applyRecommendations = useApplyCarePlanRecommendations();
  const completeIntervention = useCompleteIntervention();
  const applyCooldown = useActionCooldown(1000);
  const completeCooldown = useActionCooldown(1000);
  const { toast } = useToast();

  return (
    <>
      {recommendations && recommendations.recommendations.length > 0 && (
        <div className="mb-8 rounded-2xl border border-primary/30 bg-card p-6 shadow-sm">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <ListChecks className="w-5 h-5 text-primary" aria-hidden />
                What to do next
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                {RECOMMENDATION_DISCLOSURE}
              </p>
              {outcomes && (
                <p className="text-sm text-muted-foreground mt-2">
                  7-day adherence:{" "}
                  <span className="font-semibold text-foreground">
                    {Math.round(outcomes.adherence7d.rate * 100)}%
                  </span>
                  {outcomes.adherence7d.dataQualityNote ? (
                    <span className="block text-xs mt-1">{outcomes.adherence7d.dataQualityNote}</span>
                  ) : null}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={
                applyRecommendations.isPending ||
                applyCooldown.coolingDown ||
                activeChildId == null
              }
              onClick={() => {
                applyCooldown.trigger(() => {
                  if (activeChildId == null) return;
                  applyRecommendations.mutate(
                    { childId: activeChildId },
                    {
                      onSuccess: (data) => {
                        const n = data.inserted.length;
                        const skipped = data.skipped.length;
                        toast({
                          title: n > 0 ? "Added to care plan" : "Care plan unchanged",
                          description:
                            n > 0
                              ? `${n} goal(s) added${skipped > 0 ? `; ${skipped} skipped (already active or cooldown).` : "."}`
                              : skipped > 0
                                ? "All recommendations were already on the plan or in cooldown."
                                : "No new goals to add.",
                        });
                      },
                      onError: (e) => {
                        toast({ title: "Could not update care plan", description: e.message, variant: "destructive" });
                      },
                    },
                  );
                });
              }}
              className="inline-flex shrink-0 items-center justify-center rounded-xl border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary disabled:opacity-50"
            >
              {applyRecommendations.isPending ? "Adding…" : "Add to care plan"}
            </button>
          </div>

          <ul className="space-y-3">
            {recommendations.recommendations.slice(0, 3).map((rec) => (
              <li key={rec.interventionId} className="rounded-xl border border-border/60 bg-muted/20 p-4">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Priority {rec.rank} · triggered by {rec.triggeredByPatterns.join(", ")}
                    </div>
                    <div className="font-semibold text-foreground mt-1">{rec.title}</div>
                    <p className="text-sm text-muted-foreground mt-1">{rec.caregiverAction}</p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={
                        completeIntervention.isPending ||
                        completeCooldown.coolingDown ||
                        activeChildId == null
                      }
                      onClick={() => {
                        completeCooldown.trigger(() => {
                          if (activeChildId == null) return;
                          completeIntervention.mutate(
                            { childId: activeChildId, interventionId: rec.interventionId },
                            {
                              onSuccess: (data) => {
                                toast({
                                  title: data.isDuplicate ? "Already logged" : "Marked complete",
                                  description: data.cooldownExpiresAt
                                    ? `Cooldown until ${new Date(data.cooldownExpiresAt).toLocaleString()}`
                                    : "Recommendations will refresh on next load.",
                                });
                              },
                              onError: (e) => {
                                toast({
                                  title: "Could not log completion",
                                  description: e.message,
                                  variant: "destructive",
                                });
                              },
                            },
                          );
                        });
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-border px-3 py-2 text-sm font-medium text-foreground disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden />
                      Done
                    </button>
                    <Link
                      href={rec.href}
                      className="inline-flex items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
                    >
                      Do this
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {recommendations.suppressed.length > 0 && (
            <p className="text-xs text-muted-foreground mt-4">
              {recommendations.suppressed.length} intervention(s) suppressed (cooldown/contraindication). See API trace for details.
            </p>
          )}
        </div>
      )}

      {recommendations && recommendations.patterns.length > 0 && recommendations.recommendations.length === 0 && (
        <div className="mb-8 rounded-2xl border border-border/50 bg-card p-6 text-sm text-muted-foreground">
          Patterns detected ({recommendations.patterns.map((p) => p.patternId).join(", ")}) but no interventions are currently
          eligible — check suppressions or log more ABC/tablet activity.
        </div>
      )}
    </>
  );
}
