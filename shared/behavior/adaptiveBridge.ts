import type { InterventionId } from "./interventionCatalog";
import type { AdaptiveEventEnvelope } from "../adaptive/events";
import type { ChildProfile } from "../schema";

export type AdaptiveBridgeStorage = {
  getChildProfile(childId: number): Promise<ChildProfile | undefined>;
  updateChildProfile(
    childId: number,
    updates: Partial<Pick<ChildProfile, "complexityLevel">>,
  ): Promise<ChildProfile | undefined>;
};

/**
 * Maps completed behavior interventions to adaptive / profile actions.
 * Caregiver must explicitly mark Done — no automatic tablet changes from patterns alone.
 */
export type AdaptiveBridgeResult = {
  applied: boolean;
  actions: string[];
};

export async function applyInterventionAdaptiveEffects<S extends AdaptiveBridgeStorage>(
  storage: S,
  childId: number,
  interventionId: InterventionId,
  deps: {
    reconcileAdaptiveBaseline: (storage: S, childId: number) => Promise<unknown>;
    applyAdaptiveEvent: (storage: S, event: AdaptiveEventEnvelope) => Promise<unknown>;
  },
): Promise<AdaptiveBridgeResult> {
  const actions: string[] = [];

  switch (interventionId) {
    case "REDUCE_TABLET_COMPLEXITY": {
      const profile = await storage.getChildProfile(childId);
      if (!profile) return { applied: false, actions };
      const current = profile.complexityLevel ?? 2;
      const next = Math.max(1, current - 1);
      if (next === current) return { applied: false, actions };
      await storage.updateChildProfile(childId, { complexityLevel: next });
      actions.push(`complexityLevel:${current}→${next}`);
      await deps.reconcileAdaptiveBaseline(storage, childId);
      actions.push("adaptiveBaselineReconciled");
      return { applied: true, actions };
    }
    case "ENABLE_REGULATION_MODE": {
      await deps.applyAdaptiveEvent(storage, {
        eventId: `intervention-${interventionId}-${childId}-${Date.now()}`,
        childId,
        schemaVersion: 1,
        origin: "caregiver",
        eventType: "STABILITY_SIGNAL_RECORDED",
        payload: {
          regulationStability: 0.58,
          transitionReadiness: 0.48,
        },
      });
      actions.push("stabilitySignalRecorded");
      return { applied: true, actions };
    }
    case "REVIEW_SENSORY_ENVIRONMENT": {
      await deps.applyAdaptiveEvent(storage, {
        eventId: `intervention-${interventionId}-${childId}-${Date.now()}`,
        childId,
        schemaVersion: 1,
        origin: "caregiver",
        eventType: "STABILITY_SIGNAL_RECORDED",
        payload: {
          interactionTolerance: 0.42,
        },
      });
      actions.push("sensoryReviewSignal");
      return { applied: true, actions };
    }
    default:
      return { applied: false, actions };
  }
}
