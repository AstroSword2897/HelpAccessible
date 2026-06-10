import { normalizeTag } from "../normalize";
import type { AnalyticsConfig } from "../analytics/config";
import type { Insight } from "../analytics/types";
import type { LearnerProfile } from "./types";

export type FunctionHypothesis = "escape" | "attention" | "tangible" | "automatic" | "unknown";

export type FunctionHypothesisRule = {
  id: string;
  when: (pattern: Insight, profile: LearnerProfile | null, config: AnalyticsConfig) => boolean;
  result: FunctionHypothesis;
};

/** Evaluated in order; first match wins. All outputs are confirmed: false (CF-1). */
export const FUNCTION_HYPOTHESIS_RULES: FunctionHypothesisRule[] = [
  {
    id: "correlation_known_difficulty",
    when: (p, profile) =>
      (p.patternId === "A_B_HIGH_CORRELATION" ||
        p.patternId === "A_B_HIGH_CORRELATION_ESCALATING") &&
      profile != null &&
      (p.evidence.antecedents ?? p.evidence.sampleLabels ?? []).some((a) =>
        profile.knownDifficultyContexts.includes(normalizeTag(a)),
      ),
    result: "escape",
  },
  {
    id: "prompt_dependency",
    when: (p) => p.patternId === "HIGH_PROMPT_DEPENDENCY",
    result: "attention",
  },
  {
    id: "engagement_or_recovery_unknown",
    when: (p) => p.patternId === "ENGAGEMENT_GAP" || p.patternId === "LOW_RECOVERY_RATE",
    result: "unknown",
  },
];

export function deriveFunctionHypothesis(
  pattern: Insight,
  profile: LearnerProfile | null,
  config: AnalyticsConfig,
): { hypothesis: FunctionHypothesis; confirmed: false; ruleId: string | null } {
  const rules = config.functionHypothesisRules ?? FUNCTION_HYPOTHESIS_RULES;
  for (const rule of rules) {
    if (rule.when(pattern, profile, config)) {
      return { hypothesis: rule.result, confirmed: false, ruleId: rule.id };
    }
  }
  return { hypothesis: "unknown", confirmed: false, ruleId: null };
}
