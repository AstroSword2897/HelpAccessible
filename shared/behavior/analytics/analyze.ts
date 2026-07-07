import type { BehaviorEvent, TabletEvent } from "../../schema";
import { mergeAnalyticsConfig } from "./config";
import { runBehaviorPipeline } from "../engine/pipeline";
import type { LearnerProfile } from "../journey/types";
import type { SkillStateMap } from "../journey/skillState";
import type { AnalysisResult } from "./types";

export type AnalyzeChildInput = {
  childId: number;
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
  windowDays?: number;
  now?: Date;
  config?: Parameters<typeof mergeAnalyticsConfig>[0];
  learnerProfile?: LearnerProfile | null;
  skillState?: SkillStateMap;
  inferenceRulesPhase4b?: boolean;
  usePatternRegistry?: boolean;
};

export function analyzeChild(input: AnalyzeChildInput): AnalysisResult {
  const pipelineResult = runBehaviorPipeline({
    childId: input.childId,
    behaviorEvents: input.behaviorEvents,
    tabletEvents: input.tabletEvents,
    windowDays: input.windowDays,
    now: input.now,
    config: input.config,
    learnerProfile: input.learnerProfile,
    skillState: input.skillState,
    inferenceRulesPhase4b: input.inferenceRulesPhase4b,
    usePatternRegistry: input.usePatternRegistry,
  });

  return pipelineResult.analysis;
}
