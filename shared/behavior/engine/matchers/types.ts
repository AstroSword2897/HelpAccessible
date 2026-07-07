import type { AnalyticsConfig } from "../../analytics/config";
import type { PatternDetectionMetrics } from "../../patternDetection";
import type { DetectedPattern } from "../../patternTaxonomy";
import type { BehaviorPatternId } from "../../patternTaxonomy";
import type { PipelineInput } from "../types";

export type PatternMatcher = {
  id: BehaviorPatternId;
  kind: "threshold";
  /** Evidence: see docs/behavior-evidence-map.md */
  match: (metrics: PatternDetectionMetrics, config: AnalyticsConfig) => DetectedPattern | null;
  fixture: () => { input: PipelineInput; expected: DetectedPattern | null };
};

export type PatternMatcherRegistry = Map<BehaviorPatternId, PatternMatcher>;
