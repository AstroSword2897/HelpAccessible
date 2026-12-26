import type { AnalyticsConfig } from "./analytics/config";
import type { Inference, Insight } from "./analytics/types";
import type { PatternDetectionMetrics } from "./patternDetection";
import type { LearnerProfile, SkillState } from "./journey/types";
import type { SkillStateMap } from "./journey/skillState";

export type InferenceContext = {
  insights: Insight[];
  metrics: PatternDetectionMetrics;
  config: AnalyticsConfig;
  learnerProfile: LearnerProfile | null;
  skillState: SkillStateMap;
  promptLevelDistribution?: PromptLevelDistribution;
};

export type PromptLevelDistribution = {
  full: number;
  partial: number;
  gesture: number;
  independent: number;
  unknown: number;
};

export type InferenceRule = {
  id: string;
  enabled: boolean;
  when: (ctx: InferenceContext) => boolean;
  build: (ctx: InferenceContext) => Inference;
};

function findInsight(ctx: InferenceContext, patternId: Insight["patternId"]): Insight | undefined {
  return ctx.insights.find((i) => i.patternId === patternId);
}

function findAllInsights(ctx: InferenceContext, patternId: Insight["patternId"]): Insight[] {
  return ctx.insights.filter((i) => i.patternId === patternId);
}

function dominantAntecedent(ctx: InferenceContext): string | null {
  const correlations = findAllInsights(ctx, "A_B_HIGH_CORRELATION").concat(
    findAllInsights(ctx, "A_B_HIGH_CORRELATION_ESCALATING"),
  );
  if (correlations.length === 0) return null;
  const first = correlations[0]?.evidence.antecedents?.[0];
  return first ?? correlations[0]?.evidence.sampleLabels?.[0] ?? null;
}

function profileDeferredNote(ctx: InferenceContext): string[] {
  return ctx.learnerProfile == null ? ["PROFILE_INCOMPLETE: personalization deferred"] : [];
}

/** R1 — safety */
const ruleR1: InferenceRule = {
  id: "R1",
  enabled: true,
  when: (ctx) => {
    const rs = ctx.metrics.recoveryStats;
    // M4: LOW_RECOVERY_RATE must itself be present (it abstains with no Talk channel or too few moments), so a raw
    // rate of 0 from missing tablet data can't raise an urgent review.
    return (
      findInsight(ctx, "SEVERITY_RISING") != null &&
      findInsight(ctx, "LOW_RECOVERY_RATE") != null &&
      rs != null &&
      rs.recoveryRate < 0.3
    );
  },
  build: (ctx) => {
    const profile = ctx.learnerProfile;
    const ant = dominantAntecedent(ctx);
    const rs = ctx.metrics.recoveryStats!;
    const rationale = [
      `Talk followed ${(rs.recoveryRate * 100).toFixed(0)}% of logged hard moments, with a rising high-severity share.`,
      ...(rs.recoveryConfidenceRationale ? [rs.recoveryConfidenceRationale] : []),
      ...profileDeferredNote(ctx),
    ];
    let priority: Inference["priority"] = 1;
    const suggestedActions = ["Schedule an immediate clinical review of recent high-severity episodes."];

    if (profile && ant && profile.highAversionTriggers.includes(ant)) {
      priority = 0;
      rationale.push(`Dominant antecedent "${ant}" is in known high-aversion triggers.`);
      if (profile.regulationStrategies.length > 0) {
        suggestedActions.push(
          ...profile.regulationStrategies.map((s) => `Offer regulation strategy: ${s}`),
        );
      }
    } else if (profile && profile.regulationStrategies.length > 0) {
      suggestedActions.push(
        ...profile.regulationStrategies.slice(0, 2).map((s) => `Consider: ${s}`),
      );
    }

    return {
      priority,
      summary: "High-severity trend with little Talk use after logged hard moments — review urgently",
      rationale,
      suggestedActions,
      confirmed: false,
      ruleId: "R1",
    };
  },
};

/**
 * R2 — antecedent audit. M11 (docs/behavior/BLM_MEASUREMENT_FIXES.md): reads every qualifying trigger loop
 * (metrics.triggerLoops), not the A→B patterns, which are capped at two and so could never show three antecedents.
 */
function loopAntecedents(ctx: InferenceContext): string[] {
  return Array.from(new Set(ctx.metrics.triggerLoops.map((loop) => loop.antecedentNorm).filter(Boolean)));
}

const ruleR2: InferenceRule = {
  id: "R2",
  enabled: true,
  when: (ctx) => loopAntecedents(ctx).length >= 3,
  build: (ctx) => {
    const profile = ctx.learnerProfile;
    const antecedents = loopAntecedents(ctx);
    const tags: string[] = [];
    const suggestedActions = [`Review antecedent patterns: ${antecedents.slice(0, 5).join(", ")}`];

    if (profile) {
      for (const a of antecedents) {
        if (!profile.knownDifficultyContexts.includes(a)) {
          tags.push("NEW_AVERSION_CANDIDATE");
          suggestedActions.push(`Novel trigger candidate: "${a}" — add to difficulty contexts after review.`);
        } else {
          tags.push("INTERVENTION_OVERDUE");
          suggestedActions.push(`Known trigger "${a}" still correlating — verify intervention fidelity.`);
        }
      }
    }

    return {
      priority: 2,
      summary: "Several different antecedents logged repeatedly — antecedent review suggested",
      rationale: [
        `${antecedents.length} different antecedents were each logged in a repeated antecedent-and-behavior pattern at least twice in this window.`,
        ...profileDeferredNote(ctx),
      ],
      suggestedActions,
      tags: tags.length ? tags : undefined,
      confirmed: false,
      ruleId: "R2",
    };
  },
};

/** R3 — engagement gap */
const ruleR3: InferenceRule = {
  id: "R3",
  enabled: false,
  when: (ctx) => {
    const gap = findInsight(ctx, "ENGAGEMENT_GAP");
    return gap != null && gap.evidence.nearMissLookback !== true;
  },
  build: (ctx) => {
    const dist = ctx.promptLevelDistribution;
    const allFull =
      dist != null &&
      dist.full > 0 &&
      dist.partial === 0 &&
      dist.gesture === 0 &&
      dist.independent === 0 &&
      dist.unknown === 0;

    if (allFull) {
      return {
        priority: 2,
        summary: "Communication gap with full-prompt dependency — prompt fading may be stalled",
        rationale: [
          "No tablet communication in window; recent taps all used full prompt level.",
          ...profileDeferredNote(ctx),
        ],
        suggestedActions: [
          "Review communication schedule and prompt-fading plan with your clinical team.",
        ],
        tags: ["PROMPT_DEPENDENCY_STALLED"],
        confirmed: false,
        ruleId: "R3",
      };
    }

    return {
      priority: 2,
      summary: "ABC logged without tablet communication — review communication schedule",
      rationale: ["Behavior data exists but no communication taps in the analysis window.", ...profileDeferredNote(ctx)],
      suggestedActions: ["Review daily communication opportunities and tablet access."],
      confirmed: false,
      ruleId: "R3",
    };
  },
};

/** R4 — context tags */
const ruleR4: InferenceRule = {
  id: "R4",
  enabled: true,
  when: (ctx) => findAllInsights(ctx, "HIGH_CONTEXT_TAG_LOAD").length >= 2,
  build: (ctx) => {
    const tags = findAllInsights(ctx, "HIGH_CONTEXT_TAG_LOAD").flatMap(
      (p) => p.evidence.sampleLabels ?? [],
    );
    return {
      priority: 2,
      summary: "Multiple high-intensity context signals active",
      rationale: [`${tags.length} context tags linked to high-severity entries.`],
      suggestedActions: tags.map((t) => `Review environment around "${t}" contexts.`),
      confirmed: false,
      ruleId: "R4",
    };
  },
};

/**
 * R5 — reinforcer satiation heuristic.
 * Guard: if ABC volume also dropped ≥30%, decline likely reflects reduced exposure (illness, holiday, etc.).
 * See CF-6.
 */
const ruleR5: InferenceRule = {
  id: "R5",
  enabled: false,
  when: (ctx) => {
    const recent = ctx.metrics.recentAvgCommunicationsPerDay;
    const prior = ctx.metrics.priorAvgCommunicationsPerDay;
    if (recent == null || prior == null || prior <= 0) return false;

    const commDecline = (prior - recent) / prior;
    const abcDecline =
      ctx.metrics.priorAbcEventCount > 0 &&
      ctx.metrics.recentAbcEventCount / ctx.metrics.priorAbcEventCount <
        ctx.config.reinforcerSatiationAbcDeclineRatio;

    return (
      commDecline > ctx.config.reinforcerSatiationCommDeclineThreshold &&
      !abcDecline &&
      prior >= 1
    );
  },
  build: (ctx) => {
    const profile = ctx.learnerProfile;
    const used = new Set<string>();
    const unused =
      profile?.reinforcerCategories.filter((c) => {
        if (used.has(c)) return false;
        return true;
      }) ?? [];

    return {
      priority: 3,
      summary: "Possible reinforcer satiation or motivating operation shift",
      rationale: [
        "Communication frequency declined >30% week-over-week while ABC logging remained stable.",
        ...profileDeferredNote(ctx),
      ],
      suggestedActions: profile
        ? [
            "Conduct preference reassessment.",
            ...unused.slice(0, 2).map((c) => `Try reinforcer category not used this window: ${c}`),
          ]
        : ["Conduct preference reassessment with your clinical team."],
      confirmed: false,
      ruleId: "R5",
    };
  },
};

/** R6 fires on this many consecutive partial-prompt sessions; R7 needs fewer than this many novel-setting trials. */
export const R6_MIN_CONSECUTIVE_PARTIAL_SESSIONS = 5;
export const R7_GENERALIZATION_TRIALS_BELOW = 3;

/** R6 — prompt fading opportunity */
const ruleR6: InferenceRule = {
  id: "R6",
  enabled: false,
  when: (ctx) => {
    if (ctx.skillState.size === 0) return false;
    for (const state of Array.from(ctx.skillState.values())) {
      if (state.consecutivePartialSessions >= R6_MIN_CONSECUTIVE_PARTIAL_SESSIONS) return true;
    }
    return false;
  },
  build: (ctx) => {
    let target: { id: number; label: string; count: number } | null = null;
    for (const state of Array.from(ctx.skillState.values())) {
      if (state.consecutivePartialSessions >= R6_MIN_CONSECUTIVE_PARTIAL_SESSIONS) {
        target = { id: state.targetId, label: state.label, count: state.consecutivePartialSessions };
        break;
      }
    }
    return {
      priority: 2,
      summary: "Prompt fading opportunity — partial prompts sustained across sessions",
      rationale: [
        `${target?.count ?? 5}+ consecutive sessions at partial prompt on "${target?.label ?? "target"}".`,
      ],
      suggestedActions: [
        `Probe independence: partial → gesture → independent for "${target?.label ?? "target"}".`,
      ],
      confirmed: false,
      ruleId: "R6",
      ...(target ? { skillTargetId: target.id } : {}),
    };
  },
};

/** R7 — generalization readiness */
function generalizationReadyTarget(ctx: InferenceContext): SkillState | undefined {
  for (const state of Array.from(ctx.skillState.values())) {
    if (state.masteryMet && state.generalizationTrialCount < R7_GENERALIZATION_TRIALS_BELOW && state.allKnownSettings) {
      return state;
    }
  }
  return undefined;
}

const ruleR7: InferenceRule = {
  id: "R7",
  enabled: false,
  when: (ctx) => ctx.learnerProfile != null && generalizationReadyTarget(ctx) != null,
  build: (ctx) => {
    const profile = ctx.learnerProfile!;
    const target = generalizationReadyTarget(ctx);
    const settings = profile.availableSettings.slice(0, 2);
    return {
      priority: 2,
      summary: "Generalization probe warranted for mastered skill in familiar settings only",
      rationale: ["Skill mastery met in known settings; novel setting trials not yet logged."],
      suggestedActions: settings.map((s) => `Plan generalization probe in: ${s}`),
      confirmed: false,
      ruleId: "R7",
      ...(target ? { skillTargetId: target.targetId } : {}),
    };
  },
};

export const INFERENCE_RULES: InferenceRule[] = [ruleR1, ruleR2, ruleR3, ruleR4, ruleR5, ruleR6, ruleR7];

export function enableInferenceRulesPhase4b(rules: InferenceRule[] = INFERENCE_RULES): InferenceRule[] {
  return rules.map((r) =>
    r.id === "R5" || r.id === "R6" || r.id === "R7" ? { ...r, enabled: true } : r,
  );
}

/** The rule definition for an id, enabled or not (B5 re-evaluates its criterion). */
export function findInferenceRule(ruleId: string, rules: readonly InferenceRule[] = INFERENCE_RULES): InferenceRule | undefined {
  return rules.find((r) => r.id === ruleId);
}

export function generateInferences(ctx: InferenceContext, rules: InferenceRule[] = INFERENCE_RULES): Inference[] {
  const fired: Inference[] = [];

  for (const rule of rules) {
    if (!rule.enabled) continue;
    try {
      if (rule.when(ctx)) {
        fired.push(rule.build(ctx));
      }
    } catch {
      // skip malformed rule evaluation
    }
  }

  const priorityZero = fired.filter((i) => i.priority === 0);
  const rest = fired
    .filter((i) => i.priority !== 0)
    .sort((a, b) => a.priority - b.priority || (a.ruleId ?? "").localeCompare(b.ruleId ?? ""))
    .slice(0, 3);

  return [...priorityZero, ...rest];
}

export function computePromptLevelDistribution(
  tabletEvents: { eventType: string; payload: Record<string, unknown>; occurredAt: unknown }[],
  windowStartMs: number,
  nowMs: number,
): PromptLevelDistribution {
  const dist = { full: 0, partial: 0, gesture: 0, independent: 0, unknown: 0 };
  for (const e of tabletEvents) {
    if (e.eventType !== "communication_tap") continue;
    const ms = new Date(String(e.occurredAt ?? "")).getTime();
    if (!Number.isFinite(ms) || ms < windowStartMs || ms > nowMs) continue;
    const level = e.payload?.promptLevel;
    if (level === "full") dist.full += 1;
    else if (level === "partial") dist.partial += 1;
    else if (level === "gesture") dist.gesture += 1;
    else if (level === "independent") dist.independent += 1;
    else dist.unknown += 1;
  }
  return dist;
}
