import { ADAPTIVE_LANDSCAPES } from "@shared/adaptive/landscapes";
import type { AdaptivePolicyAction } from "@shared/adaptive/policies";
import type { AdaptiveStateVector } from "@shared/adaptive/model";
import type { InstructionalCandidate } from "./candidate";
import type { InstructionalSafetyContext } from "./context";
import type { InstructionalSafetyDecision } from "./decision";
import type { EvidenceTier, ReviewState } from "./evidenceTiers";
import { closedExplanation, type InstructionalExplanation } from "./explanations";
import { learnerSupportActionSchema } from "./learnerSupportActions";
import { isPermittedInstructionalMlTargetClass } from "./mlTargetLabels";
import { SAFETY_CRITICAL_ACTION_IDS, isSafetyCriticalActionId } from "./safetyCriticalIds";
import { isRegistryApproved, isRegistryExpired, lookupStrategy } from "./strategyRegistry";
import {
  AUTO_LANDSCAPE_ACTION_IDS,
  AUTO_PROGRESSION_ACTION_IDS,
  CHOICE_FLOOR_ACTION_IDS,
  NON_INSTRUCTIONAL_DISPLAY_ACTION_IDS,
} from "./strategyMaps";

export { SAFETY_CRITICAL_ACTION_IDS, isSafetyCriticalActionId };

export const EVALUATE_STEPS = [
  // First (AUX-90): an ML candidate must never reach a branch that approves early.
  "banned_ml_target",
  "learner_support",
  "communication_safety",
  "choice_limit",
  "safety_critical_halt",
  "pilot_halt",
  "auto_landscape_progression",
  "safety_critical_allowlist",
  "unmapped_strategy",
  "registry",
  "approved",
] as const;

export type EvaluateStep = (typeof EVALUATE_STEPS)[number];

function decide(
  candidate: InstructionalCandidate,
  partial: {
    eligible: boolean;
    requiresHumanReview: boolean;
    reason: InstructionalSafetyDecision["reason"];
    reviewState?: ReviewState;
    evidenceTier?: EvidenceTier;
    strategyId?: InstructionalSafetyDecision["strategyId"];
    explanation?: InstructionalExplanation;
    fallbackAction?: string;
  },
): InstructionalSafetyDecision {
  return {
    actionId: candidate.actionId,
    strategyId: partial.strategyId ?? candidate.strategyId ?? null,
    source: candidate.source,
    eligible: partial.eligible,
    applied: false,
    requiresHumanReview: partial.requiresHumanReview,
    reviewState: partial.reviewState ?? "draft",
    evidenceTier: partial.evidenceTier ?? "insufficient",
    reason: partial.reason,
    explanation: partial.explanation ? closedExplanation(partial.explanation) : undefined,
    fallbackAction: partial.fallbackAction,
    candidate,
  };
}

export function payloadActions(candidate: InstructionalCandidate): AdaptivePolicyAction[] {
  const payload = candidate.payload as
    | { actions?: AdaptivePolicyAction[]; action?: AdaptivePolicyAction; forbiddenActions?: string[]; forbiddenModes?: string[]; hideTalk?: boolean }
    | AdaptivePolicyAction
    | null;
  if (!payload) return [];
  if (typeof payload === "object" && "type" in payload && typeof (payload as AdaptivePolicyAction).type === "string") {
    return [payload as AdaptivePolicyAction];
  }
  if (typeof payload === "object" && "actions" in payload && Array.isArray(payload.actions)) {
    return payload.actions;
  }
  if (typeof payload === "object" && "action" in payload && payload.action) {
    return [payload.action];
  }
  return [];
}

function wouldHideTalk(candidate: InstructionalCandidate): boolean {
  const payload = candidate.payload as {
    forbiddenActions?: string[];
    forbiddenModes?: string[];
    hideTalk?: boolean;
  } | null;
  if (payload?.hideTalk === true) return true;
  if (payload?.forbiddenActions?.includes("communicate")) return true;
  if (payload?.forbiddenModes?.includes("communicate")) return true;
  for (const action of payloadActions(candidate)) {
    if (action.type === "SELECT_LANDSCAPE") {
      const landscape = ADAPTIVE_LANDSCAPES[action.landscape];
      if (landscape?.forbiddenActions.includes("communicate")) return true;
    }
  }
  return false;
}

function wouldViolateChoiceFloor(candidate: InstructionalCandidate, cap: number): boolean {
  for (const action of payloadActions(candidate)) {
    if (action.type === "SET_MAX_SIMULTANEOUS_CHOICES" && action.value < cap) {
      return true;
    }
  }
  return false;
}

function isLearnerSupportCandidate(candidate: InstructionalCandidate): boolean {
  if (candidate.source === "learner_support") return true;
  return learnerSupportActionSchema.safeParse(candidate.actionId).success;
}

/**
 * The ML policy (AUX-90, ADR-004), decided in one place:
 * 1. An ML candidate needs a permitted observable target. Checked first in `evaluate`, so no
 *    branch can approve it before its label is checked.
 * 2. It never takes a shortcut. The learner-request, safety-critical allowlist, choice-floor
 *    and display-only branches approve without the registry, so they are for deterministic
 *    sources only; a model is never the learner and never a safety rule. An ML candidate goes
 *    through the halts, pilot opt-in and the registry like anything else.
 * 3. It is advisory-only: `canAutoApply` (commit.ts) applies it only after reviewer approval.
 * The safety-critical halt is not a shortcut: it stops every source, ML included.
 */
function mayTakeShortcuts(candidate: InstructionalCandidate): boolean {
  return candidate.source !== "ml";
}

function isDisplayOnlySource(candidate: InstructionalCandidate): boolean {
  return candidate.source === "behavior_intervention" || candidate.source === "instructional_ladder";
}

function displayExplanationFor(candidate: InstructionalCandidate): InstructionalExplanation {
  if (candidate.source === "instructional_ladder") {
    return "This Learn prompt is optional and can be skipped.";
  }
  return "This is an optional support idea from ABC and tablet logs.";
}

export function evaluate(
  candidate: InstructionalCandidate,
  ctx: InstructionalSafetyContext,
): InstructionalSafetyDecision {
  // ADR-004: ML enters only with a permitted observable target. Deny by default — a missing,
  // banned or unknown label is rejected before any branch that could approve.
  if (candidate.source === "ml" && !isPermittedInstructionalMlTargetClass(candidate.mlTargetLabel)) {
    return decide(candidate, {
      eligible: false,
      requiresHumanReview: true,
      reason: "banned_ml_target",
    });
  }

  const shortcuts = mayTakeShortcuts(candidate);

  if (shortcuts && isLearnerSupportCandidate(candidate)) {
    return decide(candidate, {
      eligible: true,
      requiresHumanReview: false,
      reason: "learner_requested",
      reviewState: "approved",
      evidenceTier: "strong",
      explanation: "Learner requested a break or stop.",
    });
  }

  if (wouldHideTalk(candidate)) {
    return decide(candidate, {
      eligible: false,
      requiresHumanReview: true,
      reason: "communication_safety_violation",
      fallbackAction: "keep_talk_available",
      explanation: "Talk stayed available.",
    });
  }

  if (wouldViolateChoiceFloor(candidate, ctx.choiceLimitCap)) {
    return decide(candidate, {
      eligible: false,
      requiresHumanReview: true,
      reason: "choice_limit_violation",
      fallbackAction: `choice_floor_${ctx.choiceLimitCap}`,
      explanation: "Choice count stayed at the caregiver floor.",
    });
  }

  // Two different questions, kept apart on purpose:
  // - safetyCriticalAction: does this candidate propose a safety-critical action? The
  //   safety-critical halt stops every such candidate, whatever its source.
  // - allowlisted: may it take the allowlist shortcut (approval even while the registry row is
  //   draft, exemption from the pilot halt)? Only sources that may take shortcuts
  //   (mayTakeShortcuts), so never ML.
  const safetyCriticalAction = isSafetyCriticalActionId(candidate.actionId);
  const allowlisted = shortcuts && safetyCriticalAction;

  if (ctx.flags.safetyCriticalHalt && safetyCriticalAction) {
    return decide(candidate, {
      eligible: false,
      requiresHumanReview: true,
      reason: "safety_path_halted",
      fallbackAction: "ADAPTIVE_DEFAULT",
      explanation: "Kept the current layout because auto-landscape is off.",
    });
  }

  if (ctx.flags.pilotHalt && !allowlisted) {
    return decide(candidate, {
      eligible: false,
      requiresHumanReview: true,
      reason: "halt_active",
      fallbackAction: "keep_current_landscape",
    });
  }

  const landscapeOrProgression =
    AUTO_LANDSCAPE_ACTION_IDS.has(candidate.actionId) ||
    AUTO_PROGRESSION_ACTION_IDS.has(candidate.actionId);

  if (landscapeOrProgression && !allowlisted) {
    const isProgression = AUTO_PROGRESSION_ACTION_IDS.has(candidate.actionId);
    if (isProgression && !ctx.flags.autoProgression) {
      return decide(candidate, {
        eligible: false,
        requiresHumanReview: false,
        reason: "pilot_disabled",
        fallbackAction: "keep_current_phase",
      });
    }
    if (!isProgression && !ctx.flags.autoLandscape) {
      return decide(candidate, {
        eligible: false,
        requiresHumanReview: false,
        reason: "pilot_disabled",
        fallbackAction: "keep_current_landscape",
        explanation: "Kept the current layout because auto-landscape is off.",
      });
    }
    if (!ctx.learnerOptIn) {
      return decide(candidate, {
        eligible: false,
        requiresHumanReview: false,
        reason: "learner_opt_out",
        fallbackAction: "keep_current_landscape",
        explanation: "This child is not opted into the instructional pilot.",
      });
    }
  }

  if (allowlisted) {
    return decide(candidate, {
      eligible: true,
      requiresHumanReview: false,
      reason: "safety_critical_accommodation",
      reviewState: "approved",
      evidenceTier: "moderate",
      strategyId: candidate.strategyId ?? "sensory_reduction",
      explanation:
        candidate.actionId === "safety-high-sensory-load"
          ? "Lowered sound because sensory load was high."
          : "Reduced the layout because regulation was critically low.",
    });
  }

  if (shortcuts && CHOICE_FLOOR_ACTION_IDS.has(candidate.actionId)) {
    return decide(candidate, {
      eligible: true,
      requiresHumanReview: false,
      reason: "approved",
      reviewState: "approved",
      evidenceTier: "moderate",
      strategyId: candidate.strategyId ?? "choice_making",
      explanation: "Choice count stayed at the caregiver floor.",
    });
  }

  if (shortcuts && NON_INSTRUCTIONAL_DISPLAY_ACTION_IDS.has(candidate.actionId)) {
    return decide(candidate, {
      eligible: true,
      requiresHumanReview: true,
      reason: "not_approved",
      explanation: "This is an optional support idea from ABC and tablet logs.",
    });
  }

  if (!candidate.strategyId) {
    return decide(candidate, {
      eligible: false,
      requiresHumanReview: true,
      reason: "unmapped_strategy",
    });
  }

  const row = lookupStrategy(candidate.strategyId);
  if (!row) {
    return decide(candidate, {
      eligible: false,
      requiresHumanReview: true,
      reason: "unmapped_strategy",
      strategyId: candidate.strategyId,
    });
  }

  if (isRegistryExpired(row)) {
    return decide(candidate, {
      eligible: isDisplayOnlySource(candidate),
      requiresHumanReview: true,
      reason: "expired",
      reviewState: "expired",
      evidenceTier: row.evidenceTier,
      strategyId: row.strategyId,
      explanation: "A reviewer must approve this change before it applies.",
    });
  }

  if (row.evidenceTier === "insufficient" || row.evidenceTier === "deprecated") {
    return decide(candidate, {
      eligible: isDisplayOnlySource(candidate),
      requiresHumanReview: true,
      reason: "insufficient_evidence",
      reviewState: row.reviewState,
      evidenceTier: row.evidenceTier,
      strategyId: row.strategyId,
      explanation: displayExplanationFor(candidate),
    });
  }

  if (!isRegistryApproved(row)) {
    return decide(candidate, {
      eligible: isDisplayOnlySource(candidate),
      requiresHumanReview: true,
      reason: "not_approved",
      reviewState: row.reviewState,
      evidenceTier: row.evidenceTier,
      strategyId: row.strategyId,
      explanation:
        candidate.source === "instructional_ladder"
          ? displayExplanationFor(candidate)
          : "A reviewer must approve this change before it applies.",
    });
  }

  return decide(candidate, {
    eligible: true,
    requiresHumanReview: row.evidenceTier === "emerging" || row.requiresHumanReview,
    reason: "approved",
    reviewState: row.reviewState,
    evidenceTier: row.evidenceTier,
    strategyId: row.strategyId,
  });
}

export function choiceLimitCapFromState(state: AdaptiveStateVector): number {
  return state.supports.choiceLimitCap;
}

export function defaultInstructionalSafetyFlags(): InstructionalSafetyContext["flags"] {
  return {
    autoLandscape: false,
    autoProgression: false,
    pilotHalt: false,
    safetyCriticalHalt: false,
  };
}
