import { z } from "zod";
import {
  ADAPTIVE_LANDSCAPE_SCHEMA_VERSION,
  ADAPTIVE_POLICY_PRIORITY,
  ADAPTIVE_POLICY_SCHEMA_VERSION,
  ADAPTIVE_THRESHOLDS,
  ADAPTIVE_MAX_SIMULTANEOUS_CHOICES,
  ADAPTIVE_MIN_SIMULTANEOUS_CHOICES,
} from "./constants";
import {
  adaptiveDensitySchema,
  adaptiveIntensitySchema,
  adaptiveLandscapeIdSchema,
  adaptiveStateVectorSchema,
  clampChoiceLimit,
  adaptiveScoredFieldSchema,
  isAdaptiveFieldScored,
  type AdaptiveStateVector,
} from "./model";
import { freezeAdaptiveValue } from "./guards";

export const adaptivePolicyConditionPathSchema = z.enum([
  "communicationAccess",
  "regulationStability",
  "sensoryLoad.sound",
  "sensoryLoad.visual",
  "sensoryLoad.haptic",
  "presentationPacePreset",
  "executiveFunctionSupportNeed",
  "interactionTolerance",
  "transitionReadiness",
  "sessionDemand",
]);
export type AdaptivePolicyConditionPath = z.infer<typeof adaptivePolicyConditionPathSchema>;

const adaptivePolicyOperatorSchema = z.enum([">", ">=", "<", "<=", "=="]);
type AdaptivePolicyOperator = z.infer<typeof adaptivePolicyOperatorSchema>;

export const adaptivePolicyActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("SELECT_LANDSCAPE"),
    landscape: adaptiveLandscapeIdSchema,
  }),
  z.object({
    type: z.literal("SET_MAX_SIMULTANEOUS_CHOICES"),
    value: z.number().int().min(ADAPTIVE_MIN_SIMULTANEOUS_CHOICES).max(ADAPTIVE_MAX_SIMULTANEOUS_CHOICES),
  }),
  z.object({
    type: z.literal("SET_SINGLE_FOCUS"),
    value: z.boolean(),
  }),
  z.object({
    type: z.literal("SET_TRANSITION_GATING"),
    value: z.boolean(),
  }),
  z.object({
    type: z.literal("SET_INTERACTION_DENSITY"),
    value: adaptiveDensitySchema,
  }),
  z.object({
    type: z.literal("SET_SENSORY_INTENSITY"),
    channel: z.enum(["audio", "visual", "haptic", "all"]),
    value: adaptiveIntensitySchema,
  }),
]);
export type AdaptivePolicyAction = z.infer<typeof adaptivePolicyActionSchema>;

export const adaptivePolicyConditionSchema = z.object({
  path: adaptivePolicyConditionPathSchema,
  operator: adaptivePolicyOperatorSchema,
  value: z.number().min(0).max(1),
});
export type AdaptivePolicyCondition = z.infer<typeof adaptivePolicyConditionSchema>;

export const adaptivePolicyRuleSchema = z.object({
  id: z.string().min(3).max(120),
  schemaVersion: z.literal(ADAPTIVE_POLICY_SCHEMA_VERSION),
  priority: z.number().int().min(0).max(1000),
  domain: z.enum(["safety", "stability", "support", "defaults"]),
  stabilityClass: z.enum(["critical", "guarded", "normal"]),
  all: z.array(adaptivePolicyConditionSchema).min(1),
  action: adaptivePolicyActionSchema,
  explanation: z.string().min(8).max(240),
  reversible: z.boolean().default(true),
});
export type AdaptivePolicyRule = z.infer<typeof adaptivePolicyRuleSchema>;

export const adaptivePolicyTraceStepSchema = z.object({
  ruleId: z.string(),
  matched: z.boolean(),
  applied: z.boolean(),
  reason: z.enum(["applied", "condition_not_met", "conflict", "unscored"]).default("applied"),
  explanation: z.string(),
  targetKey: z.string().optional(),
});
export type AdaptivePolicyTraceStep = z.infer<typeof adaptivePolicyTraceStepSchema>;

export const adaptivePolicyEvaluationSchema = z.object({
  schemaVersion: z.literal(ADAPTIVE_POLICY_SCHEMA_VERSION),
  matchedRuleIds: z.array(z.string()),
  resolvedActions: z.array(adaptivePolicyActionSchema),
  trace: z.array(adaptivePolicyTraceStepSchema),
});
export type AdaptivePolicyEvaluation = z.infer<typeof adaptivePolicyEvaluationSchema>;

function getPathValue(state: AdaptiveStateVector, path: AdaptivePolicyConditionPath): number {
  switch (path) {
    case "communicationAccess": return state.communicationAccess;
    case "regulationStability": return state.regulationStability;
    case "sensoryLoad.sound": return state.sensoryLoad.sound;
    case "sensoryLoad.visual": return state.sensoryLoad.visual;
    case "sensoryLoad.haptic": return state.sensoryLoad.haptic;
    case "presentationPacePreset": return state.presentationPacePreset;
    case "executiveFunctionSupportNeed": return state.executiveFunctionSupportNeed;
    case "interactionTolerance": return state.interactionTolerance;
    case "transitionReadiness": return state.transitionReadiness;
    case "sessionDemand": return state.sessionDemand;
  }
}

/** ADP-2 §3.2: a condition on a field that still holds the unanswered-domain placeholder is not considered. */
function readsUnscoredField(state: AdaptiveStateVector, condition: AdaptivePolicyCondition): boolean {
  const field = adaptiveScoredFieldSchema.safeParse(condition.path);
  return field.success && !isAdaptiveFieldScored(state, field.data);
}

function evaluateCondition(
  state: AdaptiveStateVector,
  condition: AdaptivePolicyCondition,
): boolean {
  const left = getPathValue(state, condition.path);
  switch (condition.operator) {
    case ">": return left > condition.value;
    case ">=": return left >= condition.value;
    case "<": return left < condition.value;
    case "<=": return left <= condition.value;
    case "==": return left === condition.value;
  }
}

function actionTargetKey(action: AdaptivePolicyAction): string {
  switch (action.type) {
    case "SELECT_LANDSCAPE":
      return "landscape";
    case "SET_MAX_SIMULTANEOUS_CHOICES":
      return "choices";
    case "SET_SINGLE_FOCUS":
      return "singleFocus";
    case "SET_TRANSITION_GATING":
      return "transitionGate";
    case "SET_INTERACTION_DENSITY":
      return "interactionDensity";
    case "SET_SENSORY_INTENSITY":
      return `sensory:${action.channel}`;
  }
}

type CompiledPolicyRule = AdaptivePolicyRule & {
  targetKey: string;
};

export type CompiledAdaptivePolicyEngine = {
  schemaVersion: number;
  rules: CompiledPolicyRule[];
};

export function compileAdaptivePolicies(
  rulesInput: AdaptivePolicyRule[],
): CompiledAdaptivePolicyEngine {
  const rules = rulesInput.map((rule) => {
    const parsed = adaptivePolicyRuleSchema.parse(rule);
    return {
      ...parsed,
      targetKey: actionTargetKey(parsed.action),
    };
  });

  const sortedRules = [...rules].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (a.domain !== b.domain) return a.domain.localeCompare(b.domain);
    if (a.stabilityClass !== b.stabilityClass) return a.stabilityClass.localeCompare(b.stabilityClass);
    return a.id.localeCompare(b.id);
  });

  return freezeAdaptiveValue({
    schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
    rules: sortedRules,
  });
}

export function evaluateCompiledPolicies(
  engine: CompiledAdaptivePolicyEngine,
  stateInput: AdaptiveStateVector,
): AdaptivePolicyEvaluation {
  const state = adaptiveStateVectorSchema.parse(stateInput);
  const matchedRuleIds: string[] = [];
  const resolvedActions: AdaptivePolicyAction[] = [];
  const trace: AdaptivePolicyTraceStep[] = [];
  const claimedTargets = new Set<string>();

  for (const rule of engine.rules) {
    if (rule.all.some((condition) => readsUnscoredField(state, condition))) {
      trace.push({
        ruleId: rule.id,
        matched: false,
        applied: false,
        reason: "unscored",
        explanation: rule.explanation,
        targetKey: rule.targetKey,
      });
      continue;
    }
    const matched = rule.all.every((condition) => evaluateCondition(state, condition));
    if (!matched) {
      trace.push({
        ruleId: rule.id,
        matched: false,
        applied: false,
        reason: "condition_not_met",
        explanation: rule.explanation,
        targetKey: rule.targetKey,
      });
      continue;
    }

    matchedRuleIds.push(rule.id);
    if (claimedTargets.has(rule.targetKey)) {
      trace.push({
        ruleId: rule.id,
        matched: true,
        applied: false,
        reason: "conflict",
        explanation: rule.explanation,
        targetKey: rule.targetKey,
      });
      continue;
    }

    claimedTargets.add(rule.targetKey);
    resolvedActions.push(rule.action.type === "SET_MAX_SIMULTANEOUS_CHOICES"
      ? { ...rule.action, value: clampChoiceLimit(rule.action.value) }
      : rule.action);
    trace.push({
      ruleId: rule.id,
      matched: true,
      applied: true,
      reason: "applied",
      explanation: rule.explanation,
      targetKey: rule.targetKey,
    });
  }

  return freezeAdaptiveValue(adaptivePolicyEvaluationSchema.parse({
    schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
    matchedRuleIds,
    resolvedActions,
    trace,
  }));
}

export const ADAPTIVE_POLICY_RULES: AdaptivePolicyRule[] = [
  {
    id: "safety-critical-overload",
    schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
    priority: ADAPTIVE_POLICY_PRIORITY.safety,
    domain: "safety",
    stabilityClass: "critical",
    all: [{ path: "regulationStability", operator: "<", value: ADAPTIVE_THRESHOLDS.regulationCritical }],
    action: { type: "SELECT_LANDSCAPE", landscape: "MINIMAL_OVERLOAD" },
    explanation: "IF regulationStability < 0.2 THEN select MINIMAL_OVERLOAD.",
    reversible: true,
  },
  {
    id: "safety-high-sensory-load",
    schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
    priority: ADAPTIVE_POLICY_PRIORITY.safety,
    domain: "safety",
    stabilityClass: "critical",
    all: [{ path: "sensoryLoad.sound", operator: ">=", value: ADAPTIVE_THRESHOLDS.sensoryCritical }],
    action: { type: "SET_SENSORY_INTENSITY", channel: "audio", value: "low" },
    explanation: "IF sensoryLoad.sound >= 0.85 THEN set audio sensory intensity to low.",
    reversible: true,
  },
  {
    id: "stability-low-regulation",
    schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
    priority: ADAPTIVE_POLICY_PRIORITY.stability,
    domain: "stability",
    stabilityClass: "guarded",
    all: [{ path: "regulationStability", operator: "<", value: ADAPTIVE_THRESHOLDS.regulationLow }],
    action: { type: "SET_SINGLE_FOCUS", value: true },
    explanation: "IF regulationStability < 0.35 THEN enforce single-focus interaction.",
    reversible: true,
  },
  {
    id: "stability-low-transition-readiness",
    schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
    priority: ADAPTIVE_POLICY_PRIORITY.stability,
    domain: "stability",
    stabilityClass: "guarded",
    all: [{ path: "transitionReadiness", operator: "<", value: ADAPTIVE_THRESHOLDS.transitionLow }],
    action: { type: "SET_TRANSITION_GATING", value: true },
    explanation: "IF transitionReadiness < 0.4 THEN require explicit transition gating.",
    reversible: true,
  },
  {
    id: "support-high-executive-need",
    schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
    priority: ADAPTIVE_POLICY_PRIORITY.support,
    domain: "support",
    stabilityClass: "normal",
    all: [{ path: "executiveFunctionSupportNeed", operator: ">=", value: ADAPTIVE_THRESHOLDS.executiveSupportHigh }],
    action: { type: "SET_MAX_SIMULTANEOUS_CHOICES", value: 4 },
    explanation: "IF executiveFunctionSupportNeed >= 0.8 THEN limit simultaneous choices to 4.",
    reversible: true,
  },
  {
    id: "support-slow-processing",
    schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
    priority: ADAPTIVE_POLICY_PRIORITY.support,
    domain: "support",
    stabilityClass: "normal",
    all: [{ path: "presentationPacePreset", operator: "<", value: ADAPTIVE_THRESHOLDS.processingSlow }],
    action: { type: "SET_INTERACTION_DENSITY", value: "low" },
    explanation: "IF presentationPacePreset < 0.3 THEN set interaction density to low.",
    reversible: true,
  },
  {
    id: "default-structured-aac",
    schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
    priority: ADAPTIVE_POLICY_PRIORITY.defaults,
    domain: "defaults",
    stabilityClass: "normal",
    all: [{ path: "communicationAccess", operator: "<", value: ADAPTIVE_THRESHOLDS.communicationCritical }],
    action: { type: "SELECT_LANDSCAPE", landscape: "STRUCTURED_AAC" },
    explanation: "IF communicationAccess < 0.2 THEN select STRUCTURED_AAC.",
    reversible: true,
  },
  {
    id: "default-focused-learning",
    schemaVersion: ADAPTIVE_POLICY_SCHEMA_VERSION,
    priority: ADAPTIVE_POLICY_PRIORITY.defaults,
    domain: "defaults",
    stabilityClass: "normal",
    all: [
      { path: "sessionDemand", operator: "<", value: ADAPTIVE_THRESHOLDS.sessionDemandLow },
      { path: "presentationPacePreset", operator: ">=", value: 0.55 },
    ],
    action: { type: "SELECT_LANDSCAPE", landscape: "FOCUSED_LEARNING" },
    explanation: "IF sessionDemand < 0.3 AND presentationPacePreset >= 0.55 THEN select FOCUSED_LEARNING.",
    reversible: true,
  },
];

export const adaptivePolicySchemaVersionLock = z.object({
  stateSchemaVersion: z.literal(ADAPTIVE_POLICY_SCHEMA_VERSION).or(z.literal(ADAPTIVE_LANDSCAPE_SCHEMA_VERSION)),
});
