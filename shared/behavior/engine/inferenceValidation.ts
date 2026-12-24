/**
 * B5 — inference state validation (docs/behavior/INFERENCE_STATE_VALIDATION.md, ADR-020).
 *
 * Checks each heuristic inference (B4, R1–R7) against the learner's current state before anything uses it. Pure and
 * deterministic: no clock, no I/O, no logging. It never changes an inference, its priority or its actions; it does not
 * diagnose, predict or choose treatment, and it never reads B6 (which selects from patterns only).
 */
import { z } from "zod";
import type { AnalyticsConfig } from "../analytics/config";
import { inferenceSchema, type Inference, type Insight } from "../analytics/types";
import {
  findInferenceRule,
  INFERENCE_RULES,
  R6_MIN_CONSECUTIVE_PARTIAL_SESSIONS,
  R7_GENERALIZATION_TRIALS_BELOW,
  type InferenceContext,
  type InferenceRule,
  type PromptLevelDistribution,
} from "../inferenceEngine";
import type { LearnerProfile, SkillState, SkillStateMap } from "../journey/types";
import { isLearnerProfileComplete } from "../learnerProfileSchema";
import type { PatternDetectionMetrics } from "../patternDetection";
import type { MeasurementQuality } from "./measurementQuality";

export const INFERENCE_VALIDATOR_VERSION = "inference-validation-1";

export const inferenceValidationStatusSchema = z.enum(["consistent", "uncertain", "contradicted"]);
export type InferenceValidationStatus = z.infer<typeof inferenceValidationStatusSchema>;

export const inferenceValidationReasonSchema = z.enum([
  "MALFORMED_INFERENCE",
  "UNKNOWN_RULE",
  "RULE_CRITERION_NOT_MET",
  "RULE_CRITERION_UNEVALUABLE",
  "MEASUREMENT_ABSTAINED",
  "ABC_EVENTS_TRUNCATED",
  "TABLET_EVENTS_TRUNCATED",
  "NO_INTERVENTION_OBSERVATIONS",
  "REQUIRED_PATTERN_ABSENT",
  "CONFLICTING_PATTERN",
  "RECOVERY_MEASURE_MISSING",
  "RECOVERY_CONFIDENCE_LOW",
  "PROFILE_MISSING",
  "PROFILE_FIELD_EMPTY",
  "PROFILE_TIMESTAMP_INVALID",
  "SKILL_TARGET_UNREFERENCED",
  "SKILL_STATE_MISSING",
  "SKILL_STATE_STALE",
  "SKILL_STATE_CONTRADICTS",
  "MASTERY_UNCONFIRMED",
]);
export type InferenceValidationReason = z.infer<typeof inferenceValidationReasonSchema>;

/** Reasons that mean current data conflicts with the inference; every other reason leaves it unconfirmed. */
const CONTRADICTING_REASONS: ReadonlySet<InferenceValidationReason> = new Set([
  "RULE_CRITERION_NOT_MET",
  "REQUIRED_PATTERN_ABSENT",
  "SKILL_STATE_CONTRADICTS",
]);

/** An evidence reference: ids, field names and numbers only — never free-text labels, notes or profile values. */
export const evidenceRefSchema = z.object({
  kind: z.enum(["pattern", "metric", "skill_state", "profile", "measurement"]),
  ref: z.string(),
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
});
export type EvidenceRef = z.infer<typeof evidenceRefSchema>;

export const inferenceDownstreamSchema = z.enum(["actionable", "safety_hold_only", "withheld"]);
export type InferenceDownstream = z.infer<typeof inferenceDownstreamSchema>;

export const inferenceValidationSchema = z.object({
  inferenceId: z.string(),
  ruleId: z.string().nullable(),
  validatorVersion: z.literal(INFERENCE_VALIDATOR_VERSION),
  status: inferenceValidationStatusSchema,
  reasonCodes: z.array(inferenceValidationReasonSchema),
  rationale: z.array(z.string()),
  supportingEvidence: z.array(evidenceRefSchema),
  conflictingEvidence: z.array(evidenceRefSchema),
  missingEvidence: z.array(z.string()),
  freshness: z.object({
    evaluatedAt: z.string(),
    windowStart: z.string(),
    windowEnd: z.string(),
    skillLastSessionAt: z.string().nullable(),
    profileUpdatedAt: z.string().nullable(),
  }),
  requiresHumanReview: z.boolean(),
  downstream: inferenceDownstreamSchema,
  permittedDownstream: z.boolean(),
});
export type InferenceValidation = z.infer<typeof inferenceValidationSchema>;

export type InferenceValidationContext = {
  insights: readonly Insight[];
  metrics: PatternDetectionMetrics;
  config: AnalyticsConfig;
  learnerProfile: LearnerProfile | null;
  skillState: SkillStateMap;
  promptLevelDistribution?: PromptLevelDistribution;
  measurementQuality: MeasurementQuality;
  /** True when the pipeline withholds its result for measurement quality (never on the crisis path). */
  measurementAbstained: boolean;
  loadMeta?: { eventsTruncated: boolean; abcEventsTruncated: boolean };
  window: { windowStartMs: number; windowEndMs: number };
  now: Date;
  /** Rule definitions used to re-evaluate criteria; defaults to INFERENCE_RULES (enabled or not). */
  rules?: readonly InferenceRule[];
};

/** Findings collected while checking one inference. */
type Findings = {
  reasons: InferenceValidationReason[];
  supporting: EvidenceRef[];
  conflicting: EvidenceRef[];
  missing: string[];
  /** False when an input the rule's criterion needs is missing, so "criterion not met" would mean "unknown". */
  criterionAssessable: boolean;
};

type RuleRequirement = {
  /** Reads ABC observations (affected by observation count and ABC truncation). */
  abcBased: boolean;
  /** Reads tablet (Talk) events, where missing events must not read as absent communication. */
  tabletBased: boolean;
  /** Uses the learner profile in its claim or actions. */
  usesProfile: boolean;
  requiredPatterns: ReadonlyArray<{ patternId: Insight["patternId"]; minCount: number }>;
  conflictingPatterns: ReadonlyArray<Insight["patternId"]>;
  check?: (inference: Inference, ctx: InferenceValidationContext, f: Findings) => void;
};

const RULE_REQUIREMENTS: Readonly<Record<string, RuleRequirement>> = {
  R1: {
    abcBased: true,
    tabletBased: true,
    usesProfile: true,
    requiredPatterns: [
      { patternId: "SEVERITY_RISING", minCount: 1 },
      { patternId: "LOW_RECOVERY_RATE", minCount: 1 },
    ],
    conflictingPatterns: ["SEVERITY_EASING"],
    check: checkRecovery,
  },
  R2: { abcBased: true, tabletBased: false, usesProfile: true, requiredPatterns: [], conflictingPatterns: [], check: checkAntecedentLoops },
  R3: { abcBased: true, tabletBased: true, usesProfile: false, requiredPatterns: [{ patternId: "ENGAGEMENT_GAP", minCount: 1 }], conflictingPatterns: [] },
  R4: { abcBased: true, tabletBased: false, usesProfile: false, requiredPatterns: [{ patternId: "HIGH_CONTEXT_TAG_LOAD", minCount: 2 }], conflictingPatterns: [] },
  R5: { abcBased: true, tabletBased: true, usesProfile: true, requiredPatterns: [], conflictingPatterns: ["ENGAGEMENT_STEADY"], check: checkCommunicationTrend },
  R6: { abcBased: false, tabletBased: false, usesProfile: false, requiredPatterns: [], conflictingPatterns: [], check: checkPromptFading },
  R7: { abcBased: false, tabletBased: false, usesProfile: true, requiredPatterns: [], conflictingPatterns: [], check: checkGeneralization },
};

const RATIONALE: Readonly<Record<InferenceValidationReason, string>> = {
  MALFORMED_INFERENCE: "The inference could not be read, so it was not used.",
  UNKNOWN_RULE: "No known rule produced this inference, so its criterion could not be checked.",
  RULE_CRITERION_NOT_MET: "Current data no longer meets the rule that produced this inference.",
  RULE_CRITERION_UNEVALUABLE: "The rule's criterion could not be evaluated on current data.",
  MEASUREMENT_ABSTAINED: "Measurement quality was insufficient, so the result was withheld.",
  ABC_EVENTS_TRUNCATED: "The ABC history was cut off, so behaviour evidence may be incomplete.",
  TABLET_EVENTS_TRUNCATED: "The tablet history was cut off; missing taps are not evidence of absent communication.",
  NO_INTERVENTION_OBSERVATIONS: "No intervention-period ABC observations were logged in the window.",
  REQUIRED_PATTERN_ABSENT: "A pattern this inference depends on is not present in the current window.",
  CONFLICTING_PATTERN: "A pattern pointing the other way is present in the same window.",
  RECOVERY_MEASURE_MISSING: "No recovery measurement is available for this window.",
  RECOVERY_CONFIDENCE_LOW: "The recovery measurement has low stated confidence.",
  PROFILE_MISSING: "The learner profile this inference relies on is missing.",
  PROFILE_FIELD_EMPTY: "A learner-profile field this inference relies on is empty; an empty field is not evidence.",
  PROFILE_TIMESTAMP_INVALID: "The learner profile's update time is after the evaluation time.",
  SKILL_TARGET_UNREFERENCED: "The inference does not say which skill target it is about.",
  SKILL_STATE_MISSING: "There is no current skill state for the referenced target.",
  SKILL_STATE_STALE: "The referenced target's last session is older than the analysis window.",
  SKILL_STATE_CONTRADICTS: "The referenced target's current skill state rules this inference out.",
  MASTERY_UNCONFIRMED: "Mastery is computed but not confirmed, so readiness rests on a proposal.",
};

const iso = (ms: number) => new Date(ms).toISOString();

function addReason(f: Findings, reason: InferenceValidationReason): void {
  if (!f.reasons.includes(reason)) f.reasons.push(reason);
}

function countPattern(ctx: InferenceValidationContext, patternId: Insight["patternId"]): number {
  return ctx.insights.filter((p) => p.patternId === patternId).length;
}

function checkMeasurement(req: RuleRequirement, ctx: InferenceValidationContext, f: Findings): void {
  const q = ctx.measurementQuality;
  f.supporting.push({ kind: "measurement", ref: "status", value: q.status });
  if (ctx.measurementAbstained) {
    addReason(f, "MEASUREMENT_ABSTAINED");
    f.missing.push(...q.abstentionReasons.map((r) => `measurement:${r}`));
    return;
  }
  if (req.abcBased && ctx.loadMeta?.abcEventsTruncated) addReason(f, "ABC_EVENTS_TRUNCATED");
  if (req.tabletBased && ctx.loadMeta?.eventsTruncated && !ctx.loadMeta.abcEventsTruncated) {
    addReason(f, "TABLET_EVENTS_TRUNCATED");
  }
  if (req.abcBased) {
    f.supporting.push({ kind: "measurement", ref: "interventionObservationCount", value: q.interventionObservationCount });
    if (q.interventionObservationCount === 0) addReason(f, "NO_INTERVENTION_OBSERVATIONS");
  }
}

function checkPatterns(req: RuleRequirement, ctx: InferenceValidationContext, f: Findings): void {
  for (const { patternId, minCount } of req.requiredPatterns) {
    const count = countPattern(ctx, patternId);
    if (count >= minCount) {
      f.supporting.push({ kind: "pattern", ref: patternId, value: count });
    } else if (!ctx.measurementAbstained) {
      // During abstention patterns are emptied on purpose: absence there is not a contradiction.
      addReason(f, "REQUIRED_PATTERN_ABSENT");
      f.conflicting.push({ kind: "pattern", ref: patternId, value: count });
    }
  }
  for (const patternId of req.conflictingPatterns) {
    const conflict = ctx.insights.find((p) => p.patternId === patternId);
    if (conflict) {
      addReason(f, "CONFLICTING_PATTERN");
      f.conflicting.push({ kind: "pattern", ref: patternId, value: conflict.severity });
    }
  }
}

function checkProfile(req: RuleRequirement, ctx: InferenceValidationContext, f: Findings): void {
  if (!req.usesProfile) return;
  const profile = ctx.learnerProfile;
  if (profile == null) {
    f.missing.push("PROFILE_MISSING");
    return;
  }
  if (!isLearnerProfileComplete(profile)) f.missing.push("PROFILE_INCOMPLETE");
  const updatedMs = profile.updatedAt instanceof Date ? profile.updatedAt.getTime() : Number.NaN;
  if (!Number.isFinite(updatedMs) || updatedMs > ctx.now.getTime()) addReason(f, "PROFILE_TIMESTAMP_INVALID");
}

function checkRecovery(_inference: Inference, ctx: InferenceValidationContext, f: Findings): void {
  const rs = ctx.metrics.recoveryStats;
  if (rs == null) {
    addReason(f, "RECOVERY_MEASURE_MISSING");
    f.missing.push("metrics.recoveryStats");
    f.criterionAssessable = false;
    return;
  }
  f.supporting.push({ kind: "metric", ref: "recoveryStats.recoveryRate", value: rs.recoveryRate });
  f.supporting.push({ kind: "metric", ref: "recoveryStats.recoveryConfidence", value: rs.recoveryConfidence });
  if (rs.recoveryConfidence === "low") addReason(f, "RECOVERY_CONFIDENCE_LOW");
}

function checkAntecedentLoops(inference: Inference, ctx: InferenceValidationContext, f: Findings): void {
  const antecedents = new Set(ctx.metrics.triggerLoops.map((l) => l.antecedentNorm).filter(Boolean));
  f.supporting.push({ kind: "metric", ref: "triggerLoops.qualifyingAntecedentCount", value: antecedents.size });
  const profile = ctx.learnerProfile;
  if (inference.tags?.includes("NEW_AVERSION_CANDIDATE") && profile && profile.knownDifficultyContexts.length === 0) {
    addReason(f, "PROFILE_FIELD_EMPTY");
    f.missing.push("profile.knownDifficultyContexts");
  }
}

function checkCommunicationTrend(_inference: Inference, ctx: InferenceValidationContext, f: Findings): void {
  const { recentAvgCommunicationsPerDay: recent, priorAvgCommunicationsPerDay: prior } = ctx.metrics;
  if (recent == null || prior == null) {
    f.missing.push("metrics.communicationsPerDay");
    f.criterionAssessable = false;
    return;
  }
  f.supporting.push({ kind: "metric", ref: "recentAvgCommunicationsPerDay", value: recent });
  f.supporting.push({ kind: "metric", ref: "priorAvgCommunicationsPerDay", value: prior });
}

/** Locates the referenced target's current state, recording freshness; returns undefined when it can't be checked. */
function currentTarget(inference: Inference, ctx: InferenceValidationContext, f: Findings): SkillState | undefined {
  if (inference.skillTargetId == null) {
    addReason(f, "SKILL_TARGET_UNREFERENCED");
    f.criterionAssessable = false;
    return undefined;
  }
  const state = ctx.skillState.get(inference.skillTargetId);
  if (!state) {
    addReason(f, "SKILL_STATE_MISSING");
    f.missing.push(`skill_state:${inference.skillTargetId}`);
    f.criterionAssessable = false;
    return undefined;
  }
  const lastMs = state.lastSessionDate?.getTime() ?? Number.NaN;
  if (!Number.isFinite(lastMs) || lastMs < ctx.window.windowStartMs) addReason(f, "SKILL_STATE_STALE");
  return state;
}

function skillRef(state: SkillState, field: keyof SkillState): EvidenceRef {
  const raw = state[field];
  const value = raw instanceof Date ? raw.toISOString() : (raw as string | number | boolean | null);
  return { kind: "skill_state", ref: `${state.targetId}.${String(field)}`, value };
}

function judgeSkillFields(
  state: SkillState,
  f: Findings,
  fields: ReadonlyArray<{ field: keyof SkillState; contradicts: boolean }>,
): void {
  for (const { field, contradicts } of fields) {
    if (contradicts) {
      f.conflicting.push(skillRef(state, field));
      addReason(f, "SKILL_STATE_CONTRADICTS");
    } else {
      f.supporting.push(skillRef(state, field));
    }
  }
}

function checkPromptFading(inference: Inference, ctx: InferenceValidationContext, f: Findings): void {
  const state = currentTarget(inference, ctx, f);
  if (!state) return;
  judgeSkillFields(state, f, [
    { field: "promptDependencyLevel", contradicts: state.promptDependencyLevel === "independent" },
    { field: "consecutivePartialSessions", contradicts: state.consecutivePartialSessions < R6_MIN_CONSECUTIVE_PARTIAL_SESSIONS },
  ]);
  f.supporting.push(skillRef(state, "phase"), skillRef(state, "accuracyLast5Sessions"), skillRef(state, "consecutiveAccurateSessions"));
}

function checkGeneralization(inference: Inference, ctx: InferenceValidationContext, f: Findings): void {
  const profile = ctx.learnerProfile;
  if (profile == null) {
    addReason(f, "PROFILE_MISSING");
    f.criterionAssessable = false;
  } else if (profile.availableSettings.length === 0) {
    addReason(f, "PROFILE_FIELD_EMPTY");
    f.missing.push("profile.availableSettings");
  } else {
    f.supporting.push({ kind: "profile", ref: "availableSettings.count", value: profile.availableSettings.length });
  }
  const state = currentTarget(inference, ctx, f);
  if (!state) return;
  judgeSkillFields(state, f, [
    { field: "masteryMet", contradicts: !state.masteryMet },
    { field: "generalizationTrialCount", contradicts: state.generalizationTrialCount >= R7_GENERALIZATION_TRIALS_BELOW },
    { field: "allKnownSettings", contradicts: !state.allKnownSettings },
  ]);
  if (state.phaseIsProposal) addReason(f, "MASTERY_UNCONFIRMED");
  f.supporting.push(skillRef(state, "phase"));
}

/** Re-runs the producing rule's own criterion on current data (no threshold is copied here). */
function checkRuleCriterion(rule: InferenceRule, ctx: InferenceValidationContext, f: Findings): void {
  if (ctx.measurementAbstained || !f.criterionAssessable) return;
  const inferenceCtx: InferenceContext = {
    insights: [...ctx.insights],
    metrics: ctx.metrics,
    config: ctx.config,
    learnerProfile: ctx.learnerProfile,
    skillState: ctx.skillState,
    promptLevelDistribution: ctx.promptLevelDistribution,
  };
  try {
    if (!rule.when(inferenceCtx)) addReason(f, "RULE_CRITERION_NOT_MET");
  } catch {
    addReason(f, "RULE_CRITERION_UNEVALUABLE");
  }
}

function statusFrom(reasons: readonly InferenceValidationReason[]): InferenceValidationStatus {
  if (reasons.some((r) => CONTRADICTING_REASONS.has(r))) return "contradicted";
  return reasons.length > 0 ? "uncertain" : "consistent";
}

/** Safety class: R1, or any inference at priority 0–1. Never dropped for qualified evidence (doc §4). */
function isSafetyClass(inference: Inference): boolean {
  return inference.ruleId === "R1" || inference.priority <= 1;
}

function downstreamFor(status: InferenceValidationStatus, safety: boolean, abstained: boolean): InferenceDownstream {
  if (abstained) return "withheld";
  if (status === "consistent") return "actionable";
  return safety ? "safety_hold_only" : "withheld";
}

function freshnessFor(ctx: InferenceValidationContext, inference: Inference | null): InferenceValidation["freshness"] {
  const target = inference?.skillTargetId != null ? ctx.skillState.get(inference.skillTargetId) : undefined;
  const profileMs = ctx.learnerProfile?.updatedAt instanceof Date ? ctx.learnerProfile.updatedAt.getTime() : Number.NaN;
  return {
    evaluatedAt: ctx.now.toISOString(),
    windowStart: iso(ctx.window.windowStartMs),
    windowEnd: iso(ctx.window.windowEndMs),
    skillLastSessionAt: target?.lastSessionDate ? target.lastSessionDate.toISOString() : null,
    profileUpdatedAt: Number.isFinite(profileMs) ? iso(profileMs) : null,
  };
}

function finish(
  base: { inferenceId: string; ruleId: string | null; safety: boolean; malformed: boolean },
  f: Findings,
  ctx: InferenceValidationContext,
  inference: Inference | null,
): InferenceValidation {
  const status = statusFrom(f.reasons);
  const downstream = base.malformed ? "withheld" : downstreamFor(status, base.safety, ctx.measurementAbstained);
  const rationale =
    f.reasons.length === 0
      ? ["Current data still meets the rule that produced this inference, and its inputs are present and current."]
      : f.reasons.map((r) => RATIONALE[r]);
  return inferenceValidationSchema.parse({
    inferenceId: base.inferenceId,
    ruleId: base.ruleId,
    validatorVersion: INFERENCE_VALIDATOR_VERSION,
    status,
    reasonCodes: f.reasons,
    rationale,
    supportingEvidence: f.supporting,
    conflictingEvidence: f.conflicting,
    missingEvidence: Array.from(new Set(f.missing)),
    freshness: freshnessFor(ctx, inference),
    requiresHumanReview: status !== "consistent" || base.safety || base.malformed,
    downstream,
    permittedDownstream: downstream !== "withheld",
  });
}

/** Validates one inference against the learner's current state. `inference` is checked at runtime. */
export function validateInferenceAgainstState(input: {
  inference: unknown;
  index: number;
  context: InferenceValidationContext;
}): InferenceValidation {
  const { context: ctx, index } = input;
  const f: Findings = { reasons: [], supporting: [], conflicting: [], missing: [], criterionAssessable: true };
  const parsed = inferenceSchema.safeParse(input.inference);
  if (!parsed.success) {
    addReason(f, "MALFORMED_INFERENCE");
    return finish({ inferenceId: `unknown:${index}`, ruleId: null, safety: false, malformed: true }, f, ctx, null);
  }
  const inference = parsed.data;
  const ruleId = inference.ruleId ?? null;
  const base = { inferenceId: `${ruleId ?? "unknown"}:${index}`, ruleId, safety: isSafetyClass(inference), malformed: false };
  const rule = ruleId ? findInferenceRule(ruleId, ctx.rules ?? INFERENCE_RULES) : undefined;
  const req = ruleId ? RULE_REQUIREMENTS[ruleId] : undefined;
  if (!rule || !req) {
    addReason(f, "UNKNOWN_RULE");
    return finish(base, f, ctx, inference);
  }
  checkMeasurement(req, ctx, f);
  checkPatterns(req, ctx, f);
  checkProfile(req, ctx, f);
  req.check?.(inference, ctx, f);
  checkRuleCriterion(rule, ctx, f);
  return finish(base, f, ctx, inference);
}

/** Validates every generated inference, in order; one result each. */
export function validateInferences(
  inferences: readonly unknown[],
  context: InferenceValidationContext,
): InferenceValidation[] {
  return inferences.map((inference, index) => validateInferenceAgainstState({ inference, index, context }));
}

/** Plain summary lines for the pipeline's human summary (counts and reason codes only). */
export function summarizeInferenceValidation(validations: readonly InferenceValidation[]): string[] {
  const withheld = validations.filter((v) => v.downstream === "withheld");
  if (withheld.length === 0) return [];
  const reasons = Array.from(new Set(withheld.flatMap((v) => v.reasonCodes))).sort();
  return [
    `${withheld.length} inference(s) withheld from recommendations after checking them against current state (${reasons.join(", ")}).`,
  ];
}
