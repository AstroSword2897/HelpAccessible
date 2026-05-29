import type { BehaviorEvent } from "@shared/schema";
import { addDays } from "@shared/behavior/primitives";
import {
  computeBehaviorRecommendations,
  type BehaviorRecommendations,
} from "@shared/behavior/recommendations";
import type { RecommendationEngineContext } from "@shared/behavior/interventionRules";
import type { InterventionId } from "@shared/behavior/interventionCatalog";
import type { IStorage } from "./storage";

export function severityCountsFromAbcEvents(events: readonly BehaviorEvent[]): {
  low: number;
  medium: number;
  high: number;
} {
  const counts = { low: 0, medium: 0, high: 0 };
  for (const e of events) {
    if (e.severity === "low" || e.severity === "medium" || e.severity === "high") {
      counts[e.severity] += 1;
    }
  }
  return counts;
}

export async function buildRecommendationEngineContext(
  storage: IStorage,
  childId: number,
  windowDays = 28,
  now = new Date(),
): Promise<RecommendationEngineContext> {
  const since = addDays(now, -windowDays);
  const [lastCompletions, completionsWindow, snapshots] = await Promise.all([
    storage.getLastCompletionsByChild(childId),
    storage.getCompletionsSince(childId, since),
    storage.listOutcomeSnapshots(childId, 100),
  ]);

  const completionCountsSince28d: Partial<Record<InterventionId, number>> = {};
  for (const row of completionsWindow) {
    const id = row.interventionId as InterventionId;
    completionCountsSince28d[id] = (completionCountsSince28d[id] ?? 0) + 1;
  }

  const recommendationCountsSince28d: Partial<Record<InterventionId, number>> = {};
  for (const snap of snapshots) {
    const at = new Date(snap.snapshotAt as Date);
    if (at < since) continue;
    for (const id of snap.recommendationIds ?? []) {
      const iid = id as InterventionId;
      recommendationCountsSince28d[iid] = (recommendationCountsSince28d[iid] ?? 0) + 1;
    }
  }

  return {
    lastCompletedAtByIntervention: Object.fromEntries(
      Object.entries(lastCompletions).map(([k, v]) => [k, v.toISOString()]),
    ),
    recommendationCountsSince28d,
    completionCountsSince28d,
    now,
  };
}

export async function loadBehaviorRecommendations(
  storage: IStorage,
  childId: number,
  windowDays = 28,
): Promise<BehaviorRecommendations> {
  const now = new Date();
  const engineContext = await buildRecommendationEngineContext(storage, childId, windowDays, now);

  const [behaviorEvents, tabletEvents] = await Promise.all([
    storage.listBehaviorEvents(childId, { limit: 200, offset: 0 }),
    storage.listTabletEvents(childId, { limit: 200, offset: 0 }),
  ]);

  return computeBehaviorRecommendations({
    childId,
    behaviorEvents,
    tabletEvents,
    windowDays,
    now,
    engineContext,
  });
}
