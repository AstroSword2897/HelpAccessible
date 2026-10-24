import type { RankedIntervention } from "./interventionRules";
import type { InterventionId } from "./interventionCatalog";
import { interventionIdSchema } from "./interventionCatalog";
import { ok, err, type Result, toISODate, addDays } from "./primitives";

export const GOAL_TEXT_VERSION = "1.0.0";

export const GOAL_TEXT_TEMPLATES: Record<InterventionId, string> = {
  PRE_TRANSITION_VISUAL_SCHEDULE:
    "Use a visual schedule or first-then board before known transitions to reduce antecedent-driven escape behavior.",
  REDUCE_TABLET_COMPLEXITY:
    "Reduce simultaneous tablet choices to 2–3 options during elevated behavior periods.",
  PRACTICE_COMMUNICATION_PHRASES:
    "Practice 2–3 Talk button phrases during calm, low-demand moments each day to build functional communication.",
  START_SHORT_LEARN_LESSON:
    "Complete at least one full Learn cycle per session to build prompt-completion momentum.",
  ENABLE_REGULATION_MODE:
    "Offer regulation mode before escalation occurs; establish it as a predictable, calm pathway.",
  PREPARE_QUIET_SPACE:
    "Identify and prepare a low-sensory recovery space the child can reliably access after high-severity episodes.",
  LOG_ABC_WITH_CONTEXT_TAGS:
    "Log each behavioral episode with antecedent, behavior, consequence, and context tags within 30 minutes of occurrence.",
  REVIEW_SENSORY_ENVIRONMENT:
    "Conduct a structured review of sound, light, and demand levels in contexts associated with identified triggers.",
  CELEBRATE_STEADY_COMMUNICATION:
    "Acknowledge and reinforce successful Talk button use with a preferred item, activity, or verbal praise.",
  PAIR_ESCAPE_LOOP_WITH_REQUESTING:
    "Prompt the child to use the tablet to request a break before the identified escape trigger occurs.",
};

export interface CarePlanItemSnapshot {
  id: number;
  interventionId: string | null;
  status: string | null;
  appliedAt: Date | null;
  source: string | null;
}

export interface CarePlanPatchItem {
  goalText: string;
  interventionId: string;
  sourcePatternId: string;
  sourceRuleId: string;
  reviewDate: Date;
  status: "active";
  source: "rule_engine";
  goalTextVersion: typeof GOAL_TEXT_VERSION;
}

export type SkipReason = "already_active" | "within_cooldown" | "no_template" | "gate_refused";

export interface SkippedIntervention {
  interventionId: string;
  reason: SkipReason;
  existingItemId?: number;
  message: string;
}

export interface CarePlanPatchResult {
  append: CarePlanPatchItem[];
  skip: SkippedIntervention[];
  digest: string;
}

export type PatchError =
  | { code: "EMPTY_RECOMMENDATIONS" }
  | { code: "INVALID_RANK"; rank: number; maxRank: number }
  | { code: "DUPLICATE_RANK"; rank: number };

export interface PatchOptions {
  selectedRanks?: number[];
  cooldownDays?: number;
  reviewOffsetDays?: number;
  now?: Date;
}

export function carePlanPatchFromRecommendations(
  recommendations: readonly RankedIntervention[],
  existingItems: readonly CarePlanItemSnapshot[],
  options: PatchOptions = {},
): Result<CarePlanPatchResult, PatchError> {
  if (recommendations.length === 0) {
    return err({ code: "EMPTY_RECOMMENDATIONS" });
  }

  const { selectedRanks, cooldownDays = 7, reviewOffsetDays = 30, now = new Date() } = options;

  if (selectedRanks !== undefined) {
    const seen = new Set<number>();
    for (const rank of selectedRanks) {
      if (rank < 1 || rank > recommendations.length) {
        return err({ code: "INVALID_RANK", rank, maxRank: recommendations.length });
      }
      if (seen.has(rank)) {
        return err({ code: "DUPLICATE_RANK", rank });
      }
      seen.add(rank);
    }
  }

  const reviewDate = addDays(now, reviewOffsetDays);
  const cooldownThreshold = addDays(now, -cooldownDays);

  const activeByIntervention = new Map<string, CarePlanItemSnapshot>();
  for (const item of existingItems) {
    if (!item.interventionId || item.status !== "active") continue;
    const existing = activeByIntervention.get(item.interventionId);
    const itemApplied = item.appliedAt ? new Date(item.appliedAt).getTime() : 0;
    const existingApplied = existing?.appliedAt ? new Date(existing.appliedAt).getTime() : 0;
    if (!existing || itemApplied > existingApplied) {
      activeByIntervention.set(item.interventionId, item);
    }
  }

  const candidates = selectedRanks
    ? recommendations.filter((r) => selectedRanks.includes(r.rank))
    : recommendations;

  const append: CarePlanPatchItem[] = [];
  const skip: SkippedIntervention[] = [];

  for (const rec of candidates) {
    const parsedId = interventionIdSchema.safeParse(rec.interventionId);
    if (!parsedId.success) {
      skip.push({
        interventionId: rec.interventionId,
        reason: "no_template",
        message: `Invalid intervention id "${rec.interventionId}".`,
      });
      continue;
    }

    const interventionId = parsedId.data;
    const template = GOAL_TEXT_TEMPLATES[interventionId];

    if (!template) {
      skip.push({
        interventionId,
        reason: "no_template",
        message: `No goal text template for "${interventionId}".`,
      });
      continue;
    }

    const existingItem = activeByIntervention.get(interventionId);
    if (existingItem) {
      const appliedAt = existingItem.appliedAt ? new Date(existingItem.appliedAt) : null;
      const withinCooldown = appliedAt !== null && appliedAt > cooldownThreshold;
      if (withinCooldown) {
        const expiresAt = addDays(appliedAt, cooldownDays);
        skip.push({
          interventionId,
          reason: "within_cooldown",
          existingItemId: existingItem.id,
          message: `Within cooldown; re-apply after ${toISODate(expiresAt)}.`,
        });
      } else {
        skip.push({
          interventionId,
          reason: "already_active",
          existingItemId: existingItem.id,
          message: "Already active in care plan.",
        });
      }
      continue;
    }

    const primaryPattern = rec.triggeredByPatterns[0] ?? "unknown";
    const primaryRule = rec.trace[0]?.ruleId ?? `${primaryPattern}→${interventionId}`;

    append.push({
      goalText: template,
      interventionId,
      sourcePatternId: primaryPattern,
      sourceRuleId: primaryRule,
      reviewDate,
      status: "active",
      source: "rule_engine",
      goalTextVersion: GOAL_TEXT_VERSION,
    });
  }

  const digest = computePatchDigest(append, skip, now);
  return ok({ append, skip, digest });
}

function computePatchDigest(
  append: readonly CarePlanPatchItem[],
  skip: readonly SkippedIntervention[],
  now: Date,
): string {
  const payload = JSON.stringify({
    appendIds: append.map((i) => i.interventionId),
    skipIds: skip.map((s) => `${s.interventionId}:${s.reason}`),
    date: toISODate(now),
  });
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = (hash * 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function toCarePlanItemSnapshot(row: {
  id: number;
  interventionId?: string | null;
  status?: string | null;
  appliedAt?: Date | null;
  source?: string | null;
}): CarePlanItemSnapshot {
  return {
    id: row.id,
    interventionId: row.interventionId ?? null,
    status: row.status ?? null,
    appliedAt: row.appliedAt ?? null,
    source: row.source ?? null,
  };
}
