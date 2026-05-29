import type { CrisisSeverity, CrisisTriggerType } from "@shared/schema";
import { loadBehaviorRecommendations } from "./behaviorPhase3";
import type { IStorage } from "./storage";

export type CrisisEvaluationInput = {
  childId: number;
  now?: Date;
};

export type FiredCrisisEvent = {
  triggerType: CrisisTriggerType;
  severity: CrisisSeverity;
  triggerPayload: Record<string, unknown>;
};

export type SuppressedTrigger = {
  triggerType: CrisisTriggerType;
  suppressedUntil: Date;
};

export type CrisisEvaluationResult = {
  triggered: FiredCrisisEvent[];
  suppressed: SuppressedTrigger[];
  evaluated: { triggerType: CrisisTriggerType; checked: boolean; reason: string }[];
};

export const SUPPRESSION_AFTER_RESOLUTION: Record<CrisisTriggerType, number> = {
  pattern_threshold: 72,
  caregiver_sos: 24,
  recommendation_neglect: 48,
};

const NEGLECT_THRESHOLD_DAYS = 5;

function patternThresholdSeverity(actionPatternCount: number): CrisisSeverity {
  if (actionPatternCount >= 3) return "critical";
  if (actionPatternCount >= 2) return "urgent";
  return "warning";
}

function neglectSeverity(days: number): CrisisSeverity {
  if (days >= 14) return "critical";
  if (days >= 8) return "urgent";
  return "warning";
}

export async function evaluateCrisisTriggers(
  input: CrisisEvaluationInput,
  storage: IStorage,
): Promise<CrisisEvaluationResult> {
  const now = input.now ?? new Date();
  const { childId } = input;

  const triggered: FiredCrisisEvent[] = [];
  const suppressed: SuppressedTrigger[] = [];
  const evaluated: CrisisEvaluationResult["evaluated"] = [];

  const suppressionRules = await storage.getCrisisSuppressionRules(childId);
  const activeSuppression = new Map(
    suppressionRules
      .filter((r) => new Date(r.suppressedUntil as Date) > now)
      .map((r) => [r.triggerType as CrisisTriggerType, new Date(r.suppressedUntil as Date)]),
  );

  const snapshots = await storage.listOutcomeSnapshots(childId, 8);
  const lastCompletions = await storage.getLastCompletionsByChild(childId);

  // ── Trigger 1: Pattern threshold ───────────────────────────────────────────
  {
    const triggerType: CrisisTriggerType = "pattern_threshold";
    const suppressedUntil = activeSuppression.get(triggerType);

    if (suppressedUntil) {
      suppressed.push({ triggerType, suppressedUntil });
      evaluated.push({
        triggerType,
        checked: false,
        reason: `Suppressed until ${suppressedUntil.toISOString()}`,
      });
    } else {
      const recs = await loadBehaviorRecommendations(storage, childId, 28);
      const actionPatterns = recs.patterns.filter((p) => p.severity === "action");

      if (actionPatterns.length > 0) {
        const recentTwo = snapshots.slice(0, 2);
        const persistentPatternIds = actionPatterns
          .filter(
            (p) =>
              recentTwo.length >= 2 &&
              recentTwo.every((s) => (s.patternIds ?? []).includes(p.patternId)),
          )
          .map((p) => p.patternId);

        if (persistentPatternIds.length > 0) {
          triggered.push({
            triggerType,
            severity: patternThresholdSeverity(persistentPatternIds.length),
            triggerPayload: {
              patternIds: persistentPatternIds,
              maxSeverity: "action",
              abcCount: recs.metricsDigest.abcEventCount,
              windowDays: 28,
            },
          });
          evaluated.push({
            triggerType,
            checked: true,
            reason: `${persistentPatternIds.length} persistent action pattern(s)`,
          });
        } else {
          evaluated.push({
            triggerType,
            checked: true,
            reason: "Action patterns present but not yet persistent across 2 snapshots",
          });
        }
      } else {
        evaluated.push({ triggerType, checked: true, reason: "No action-severity patterns" });
      }
    }
  }

  // ── Trigger 3: Recommendation neglect ────────────────────────────────────
  {
    const triggerType: CrisisTriggerType = "recommendation_neglect";
    const suppressedUntil = activeSuppression.get(triggerType);

    if (suppressedUntil) {
      suppressed.push({ triggerType, suppressedUntil });
      evaluated.push({
        triggerType,
        checked: false,
        reason: `Suppressed until ${suppressedUntil.toISOString()}`,
      });
    } else if (snapshots.length >= 2) {
      const thresholdDate = new Date(now.getTime() - NEGLECT_THRESHOLD_DAYS * 86_400_000);
      const recentSnapshots = snapshots.filter((s) => new Date(s.snapshotAt as Date) >= thresholdDate);

      if (recentSnapshots.length >= 2) {
        const allIds = recentSnapshots.map((s) => new Set(s.recommendationIds ?? []));
        const persistent = Array.from(allIds[0]).filter((id) => allIds.every((set) => set.has(id)));
        const neglected = persistent.filter((id) => !lastCompletions[id]);

        if (neglected.length > 0) {
          const oldestRelevantSnapshot = recentSnapshots.at(-1)!;
          const daysSince = Math.floor(
            (now.getTime() - new Date(oldestRelevantSnapshot.snapshotAt as Date).getTime()) /
              86_400_000,
          );
          triggered.push({
            triggerType,
            severity: neglectSeverity(daysSince),
            triggerPayload: {
              interventionIds: neglected,
              daysSinceRecommended: daysSince,
              completionCount: 0,
            },
          });
          evaluated.push({
            triggerType,
            checked: true,
            reason: `${neglected.length} intervention(s) neglected for ${daysSince} days`,
          });
        } else {
          evaluated.push({
            triggerType,
            checked: true,
            reason: "No persistent unaddressed recommendations",
          });
        }
      } else {
        evaluated.push({
          triggerType,
          checked: true,
          reason: "Insufficient snapshot history for neglect detection",
        });
      }
    } else {
      evaluated.push({ triggerType, checked: true, reason: "Fewer than 2 snapshots available" });
    }
  }

  return { triggered, suppressed, evaluated };
}

export async function persistNewCrisisTriggers(
  childId: number,
  result: CrisisEvaluationResult,
  storage: IStorage,
  onInserted?: (event: Awaited<ReturnType<IStorage["insertCrisisEvent"]>>) => Promise<void>,
): Promise<number> {
  let fired = 0;
  for (const trigger of result.triggered) {
    const existing = await storage.getOpenCrisisEvent(childId, trigger.triggerType);
    if (existing) continue;

    const event = await storage.insertCrisisEvent({
      childId,
      triggerType: trigger.triggerType,
      severity: trigger.severity,
      triggerPayload: trigger.triggerPayload,
    });
    if (onInserted) await onInserted(event);
    fired++;
  }
  return fired;
}
