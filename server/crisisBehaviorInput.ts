import type { BehaviorRecommendations } from "@shared/behavior/recommendations";
import { runBehaviorPipeline } from "@shared/behavior/engine/pipeline";
import { isLearnerProfileComplete } from "@shared/behavior/learnerProfileSchema";
import type { IStorage } from "./storage";
import {
  buildRecommendationEngineContext,
  loadPipelineEvents,
} from "./behaviorPhase3";

export type CrisisPatternInput = Pick<BehaviorRecommendations, "patterns" | "metricsDigest">;

/**
 * Crisis-specific behavior input: always windowed, no Redis recommendation cache,
 * pattern detection only (no intervention ranking side effects).
 */
export async function loadCrisisPatternInput(
  storage: IStorage,
  childId: number,
  windowDays: number,
  now = new Date(),
): Promise<CrisisPatternInput> {
  const [windowed, engineContext, profileRow] = await Promise.all([
    loadPipelineEvents(storage, childId, windowDays, now),
    buildRecommendationEngineContext(storage, childId, windowDays, now),
    storage.getLearnerProfile(childId),
  ]);

  const learnerProfile = profileRow
    ? {
        childId,
        reinforcerCategories: profileRow.reinforcerCategories,
        regulationStrategies: profileRow.regulationStrategies,
        knownDifficultyContexts: profileRow.knownDifficultyContexts,
        availableSettings: profileRow.availableSettings,
        highAversionTriggers: profileRow.highAversionTriggers,
        updatedAt: profileRow.updatedAt,
      }
    : null;

  const pipelineResult = runBehaviorPipeline({
    childId,
    behaviorEvents: windowed.behaviorEvents,
    tabletEvents: windowed.tabletEvents,
    windowDays,
    now,
    engineContext,
    learnerProfile,
    inferenceRulesPhase4b: isLearnerProfileComplete(learnerProfile),
    applyOutcomeFeedback: false,
    usePatternRegistry: true,
    loadMeta: windowed.loadMeta,
    // A safety path: never abstain on a cut-off ABC history, and count baseline-tagged entries too (review of #278).
    safetyEvaluation: true,
  });

  return {
    patterns: pipelineResult.patterns,
    metricsDigest: pipelineResult.metricsDigest,
  };
}
