import type { AnalyticsConfig } from "../analytics/config";
import type { AnalysisResult, Inference } from "../analytics/types";
import type { PatternDetectionMetrics } from "../patternDetection";
import { deriveFunctionHypothesis } from "./functionHypothesis";
import type {
  BehaviorFeedbackItem,
  JourneySessionStats,
  LearnerProfile,
  Milestone,
  NextStep,
  PersonalizedFeedback,
  ProgressionGate,
  SkillDomain,
  SkillFeedbackItem,
  SkillSessionLog,
  SkillStateMap,
} from "./types";
import { evaluateAllProgressionGates } from "./progression";

export function computeJourneyStats(sessions: SkillSessionLog[]): JourneySessionStats {
  const sessionCount = sessions.length;
  const independentCorrect = sessions.filter((s) => s.promptLevel === "independent" && s.responseCorrect).length;
  const prompted = sessions.filter((s) => s.promptLevel !== "independent").length;
  return {
    sessionCount,
    independentCorrectRate: sessionCount === 0 ? null : independentCorrect / sessionCount,
    promptRate: sessionCount === 0 ? null : prompted / sessionCount,
    novelSettingCount: sessions.filter((s) => s.settingFamiliarity === "novel").length,
    novelPersonCount: sessions.filter((s) => s.personFamiliarity === "novel").length,
    incorrectTrialCount: sessions.filter((s) => s.responseCorrect === false).length,
  };
}

function pickReinforcerForFunction(
  profile: LearnerProfile,
  hypothesis: BehaviorFeedbackItem["functionHypothesis"],
): string | null {
  const categories = profile.reinforcerCategories;
  if (categories.length === 0) return null;

  const byPrefix = (prefix: string) => categories.find((c) => c.startsWith(`${prefix}:`));
  if (hypothesis === "escape") {
    return byPrefix("sensory") ?? byPrefix("motor") ?? categories[0];
  }
  if (hypothesis === "attention") {
    return byPrefix("social") ?? categories[0];
  }
  if (hypothesis === "tangible") {
    return categories.find((c) => !c.startsWith("social:")) ?? categories[0];
  }
  return categories[0];
}

export function buildWindowSummary(input: {
  inferences: Inference[];
  metrics: PatternDetectionMetrics;
  skillStateMap: SkillStateMap;
  warnings: string[];
  windowDays: number;
}): string {
  const parts: string[] = [];

  if (input.warnings.includes("PROFILE_INCOMPLETE")) {
    parts.push("Complete the learner profile to unlock personalized recommendations.");
  }

  // Package 3 (P0-7, owner decision 2026-11-22): the journey reports progress; it no longer quotes the top BLM
  // inference (e.g. R5 "reinforcer satiation") to caregivers. Inferences are still computed by the BLM.

  const avg = input.metrics.tabletEngagement?.avgCommunicationsPerDay;
  if (avg != null) {
    // The average runs from the first Talk tap in the window, not the whole window (avgCommunicationsPerDay).
    parts.push(`Since the first Talk tap in the last ${input.windowDays} days, your child has averaged ${avg.toFixed(1)} taps a day.`);
  }

  const firstSkill = input.skillStateMap.values().next().value;
  if (firstSkill?.accuracyLast5Sessions != null) {
    parts.push(
      `${firstSkill.label}: ${Math.round(firstSkill.accuracyLast5Sessions * 100)}% accurate over recent sessions with ${firstSkill.promptDependencyLevel} prompts.`,
    );
  }

  return parts.join(" ");
}

function bestInTier(candidates: NextStep[], tier: (p: NextStep) => boolean): NextStep | null {
  const tierCandidates = candidates.filter(tier).sort((a, b) => a.priority - b.priority);
  return tierCandidates[0] ?? null;
}

/** Max 3 next steps: one slot per priority tier (Risk 3). */
export function selectNextSteps(candidates: NextStep[]): NextStep[] {
  return [
    bestInTier(candidates, (s) => s.priority <= 1),
    bestInTier(candidates, (s) => s.priority === 2),
    bestInTier(candidates, (s) => s.priority === 3),
  ].filter((s): s is NextStep => s != null);
}

export function detectMilestones(input: {
  skillStateMap: SkillStateMap;
  sessions: { promptLevel: string; occurredAt: Date; settingFamiliarity: string; responseCorrect: boolean; skillTargetId: number }[];
  metrics: PatternDetectionMetrics;
  alreadyAchieved: Set<string>;
  now?: Date;
}): Milestone[] {
  const now = input.now ?? new Date();
  const out: Milestone[] = [];

  const pushOnce = (id: string, label: string, domain: SkillDomain = "communication") => {
    if (input.alreadyAchieved.has(id)) return;
    out.push({ milestoneId: id, label, achievedAt: now, domain });
  };

  for (const state of Array.from(input.skillStateMap.values())) {
    if (state.consecutiveAccurateSessions >= 5) {
      pushOnce("CONSECUTIVE_ACCURACY_5", `Five consecutive accurate sessions on "${state.label}"`, state.domain);
    }
  }

  const independentSessions = input.sessions.filter((s) => s.promptLevel === "independent");
  if (independentSessions.length >= 1) {
    pushOnce("FIRST_INDEPENDENT_RESPONSE", "First independent response on a skill target");
  }

  const novelTrials = input.sessions.filter((s) => s.settingFamiliarity === "novel");
  if (novelTrials.length >= 1) {
    pushOnce("FIRST_GENERALIZATION", "First generalization trial in a novel setting");
  }

  return out;
}

export function generatePersonalizedFeedback(input: {
  childId: number;
  analysisResult: AnalysisResult;
  skillStateMap: SkillStateMap;
  learnerProfile: LearnerProfile | null;
  gates: ProgressionGate[];
  config: AnalyticsConfig;
  sessions?: SkillSessionLog[];
}): PersonalizedFeedback {
  const { analysisResult, skillStateMap, learnerProfile, gates, config } = input;
  const journeyStats = computeJourneyStats(input.sessions ?? []);

  if (learnerProfile == null) {
    return {
      childId: input.childId,
      windowSummary: buildWindowSummary({
        inferences: analysisResult.inferences,
        metrics: analysisResult.metrics,
        skillStateMap,
        warnings: analysisResult.meta.warnings,
        windowDays: analysisResult.meta.windowDays,
      }),
      skillFeedback: Array.from(skillStateMap.values()).map((state) => ({
        targetId: state.targetId,
        label: state.label,
        phase: state.phase,
        displayStatus: state.displayStatus,
        phaseIsProposal: state.phaseIsProposal,
        progressSummary: state.phase,
        promptingNote: null,
        nextStep: null,
        gatesBlocking: [],
      })),
      behaviorFeedback: [],
      nextStepRecommendations: [],
      journeyMilestones: [],
      journeyStats,
    };
  }

  const behaviorFeedback: BehaviorFeedbackItem[] = analysisResult.insights.map((insight) => {
    const { hypothesis, confirmed } = deriveFunctionHypothesis(insight, learnerProfile, config);
    const reinforcerSuggestion = pickReinforcerForFunction(learnerProfile, hypothesis);

    let replacementTarget: string | null = null;
    for (const state of Array.from(skillStateMap.values())) {
      if (state.phase === "acquisition" || state.phase === "fluency") {
        replacementTarget = state.label;
        break;
      }
    }

    return {
      patternId: insight.patternId,
      plainSummary: insight.summary,
      functionHypothesis: hypothesis,
      confirmed,
      replacementTarget,
      reinforcerSuggestion,
    };
  });

  const skillFeedback: SkillFeedbackItem[] = [];
  const nextStepCandidates: NextStep[] = [];
  const behaviorSafe =
    gates.find((g) => g.gateId === "GATE_BEHAVIOR_SAFE")?.passed ??
    !analysisResult.inferences.some((i) => i.priority <= 1);

  for (const state of Array.from(skillStateMap.values())) {
    const targetGates = evaluateAllProgressionGates(new Map([[state.targetId, state]]), analysisResult.inferences, learnerProfile);
    const blocking = targetGates.filter((g) => !g.passed);

    const sessionCount = state.consecutiveAccurateSessions + (state.accuracyLast5Sessions != null ? 5 : 0);
    const progressSummary = `Over recent sessions, accuracy is ${state.accuracyLast5Sessions != null ? Math.round(state.accuracyLast5Sessions * 100) : "insufficient"}% with ${state.promptDependencyLevel} prompts (${sessionCount} sessions considered).`;

    let promptingNote: string | null = null;
    const promptGate = blocking.find((g) => g.gateId === "GATE_PROMPT_REDUCED");
    if (promptGate && !promptGate.passed) {
      promptingNote = "Prompt level has not reduced over the last sessions — independence probe is not yet recommended.";
    }

    let nextStep: NextStep | null = null;
    if (state.phase === "fluency" && blocking.every((g) => g.passed || g.gateId === "GATE_BEHAVIOR_SAFE")) {
      nextStepCandidates.push({
        stepId: `fade-${state.targetId}`,
        label: `Introduce gesture prompt for "${state.label}"`,
        rationale: `Accuracy ${state.accuracyLast5Sessions != null ? Math.round(state.accuracyLast5Sessions * 100) : 0}% with partial prompts over recent sessions.`,
        abaStrategy: {
          type: "prompt_fading",
          from: "partial",
          to: "independent",
          schedule: "least-to-most across next 3 sessions",
        },
        gatesPassed: targetGates.filter((g) => g.passed).map((g) => g.gateId),
        gatesBlocking: blocking,
        priority: 2,
      });
    }

    if (state.phase === "generalization" && behaviorSafe) {
      const setting = learnerProfile.availableSettings[0] ?? "novel setting";
      nextStepCandidates.push({
        stepId: `gen-${state.targetId}`,
        label: `Generalization probe for "${state.label}" in ${setting}`,
        rationale: "Mastery met in familiar settings; generalization trials remain below threshold.",
        abaStrategy: {
          type: "generalization_probe",
          proposedSetting: setting,
          proposedPartner: "caregiver",
        },
        gatesPassed: ["GATE_BEHAVIOR_SAFE"],
        gatesBlocking: [],
        priority: 2,
      });
    }

    skillFeedback.push({
      targetId: state.targetId,
      label: state.label,
      phase: state.phase,
      displayStatus: state.displayStatus,
      phaseIsProposal: state.phaseIsProposal,
      progressSummary,
      promptingNote,
      nextStep,
      gatesBlocking: blocking,
    });
  }

  const reinforcerGate = gates.find((g) => g.gateId === "GATE_REINFORCER_VALID");
  if (reinforcerGate && !reinforcerGate.passed) {
    nextStepCandidates.push({
      stepId: "pref-assess",
      label: "Conduct preference assessment",
      rationale: "Learner profile lists fewer than two reinforcer categories.",
      abaStrategy: { type: "preference_assessment", rationale: "Expand reinforcer variety before fluency programming." },
      gatesPassed: [],
      gatesBlocking: [reinforcerGate],
      priority: 2,
    });
  }

  for (const inf of analysisResult.inferences.filter((i) => i.priority <= 1)) {
    nextStepCandidates.push({
      stepId: `inf-${inf.ruleId ?? "safety"}`,
      label: inf.summary,
      rationale: inf.rationale.join(" "),
      abaStrategy: { type: "preference_assessment", rationale: "Address safety inference before skill advancement." },
      gatesPassed: [],
      gatesBlocking: gates.filter((g) => !g.passed),
      priority: 1,
    });
  }

  return {
    childId: input.childId,
    windowSummary: buildWindowSummary({
      inferences: analysisResult.inferences,
      metrics: analysisResult.metrics,
      skillStateMap,
      warnings: analysisResult.meta.warnings,
      windowDays: analysisResult.meta.windowDays,
    }),
    skillFeedback,
    behaviorFeedback,
    nextStepRecommendations: selectNextSteps(nextStepCandidates),
    journeyMilestones: [],
    journeyStats,
  };
}
