import { analyzeChild } from "../analytics";
import { mergeAnalyticsConfig } from "../analytics/config";
import type { BehaviorEvent, TabletEvent } from "../../schema";
import { generatePersonalizedFeedback } from "./feedback";
import { evaluateAllProgressionGates } from "./progression";
import { computeSkillStateMap } from "./skillState";
import type {
  LearnerJourneyResult,
  LearnerProfile,
  SkillSessionLog,
  SkillTarget,
} from "./types";

export type BuildLearnerJourneyInput = {
  childId: number;
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
  sessions: SkillSessionLog[];
  targets: SkillTarget[];
  learnerProfile: LearnerProfile | null;
  windowDays?: number;
  now?: Date;
  config?: Parameters<typeof mergeAnalyticsConfig>[0];
  alreadyAchievedMilestones?: Set<string>;
  inferencePhase4b?: boolean;
  autoProgression?: boolean;
  generalizationApproved?: boolean;
};

export function buildLearnerJourneyResult(input: BuildLearnerJourneyInput): LearnerJourneyResult {
  const now = input.now ?? new Date();
  const config = mergeAnalyticsConfig({ windowDays: input.windowDays ?? 28, ...input.config });
  const skillStateMap = computeSkillStateMap(input.targets, input.sessions, now, {
    autoProgression: input.autoProgression ?? false,
    generalizationApproved: input.generalizationApproved ?? false,
  });

  const analysis = analyzeChild({
    childId: input.childId,
    behaviorEvents: input.behaviorEvents,
    tabletEvents: input.tabletEvents,
    windowDays: config.windowDays,
    now,
    config,
    learnerProfile: input.learnerProfile,
    skillState: skillStateMap,
    inferenceRulesPhase4b: input.inferencePhase4b ?? Boolean(input.learnerProfile),
  });

  const gates = evaluateAllProgressionGates(
    skillStateMap,
    analysis.inferences,
    input.learnerProfile,
  );

  const feedback = generatePersonalizedFeedback({
    childId: input.childId,
    analysisResult: analysis,
    skillStateMap,
    learnerProfile: input.learnerProfile,
    gates,
    config,
    sessions: input.sessions,
  });

  return {
    analysis,
    skillStateMap,
    gates,
    feedback,
    learnerProfile: input.learnerProfile,
  };
}

export { computeSkillStateMap } from "./skillState";
export { deriveFunctionHypothesis, FUNCTION_HYPOTHESIS_RULES } from "./functionHypothesis";
export { evaluateAllProgressionGates } from "./progression";
export { buildWindowSummary, generatePersonalizedFeedback, selectNextSteps, detectMilestones } from "./feedback";
export type * from "./types";
