import type { CrisisSeverity, CrisisTriggerType } from "@shared/schema";
import { loadCrisisPatternInput, type CrisisPatternInput } from "./crisisBehaviorInput";
import type { IStorage } from "./storage";
import {
  recordCrisisEvaluation,
  recordCrisisEvaluationDuration,
  recordCrisisOutcome,
  recordCrisisEvalTruncatedInput,
  withSpan,
} from "./observability/metrics";
import { crisisChildSpanAttrs } from "./observability/telemetryIds";
import { PG_UNIQUE_VIOLATION, pgErrorCode } from "./storage/db/pgErrors";

export type CrisisEvaluationSource =
  | "abc_ingest"
  | "tablet_ingest"
  | "sweep"
  | "manual_sos"
  | "child_safety_signal";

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
  child_safety_signal: 12,
};

/** Active suppression window for a trigger type, if any. */
export async function getActiveCrisisSuppression(
  storage: IStorage,
  childId: number,
  triggerType: CrisisTriggerType,
  now: Date = new Date(),
): Promise<Date | null> {
  const rules = await storage.getCrisisSuppressionRules(childId);
  const match = rules.find(
    (r) => r.triggerType === triggerType && new Date(r.suppressedUntil as Date) > now,
  );
  return match ? new Date(match.suppressedUntil as Date) : null;
}

const NEGLECT_THRESHOLD_DAYS = 5;
const WINDOW_DAYS = 28;
const MIN_PERSISTENT_SNAPSHOTS = 2;
const MAX_SNAPSHOT_AGE_DAYS = 21;

export const CRISIS_BEHAVIOR_TUNING = {
  windowDays: WINDOW_DAYS,
  neglectThresholdDays: NEGLECT_THRESHOLD_DAYS,
  minPersistentSnapshots: MIN_PERSISTENT_SNAPSHOTS,
  maxSnapshotAgeDays: MAX_SNAPSHOT_AGE_DAYS,
};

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

function daysBetween(later: Date, earlier: Date): number {
  return Math.max(0, Math.floor((later.getTime() - earlier.getTime()) / 86_400_000));
}

/**
 * ADR-019 / Package 2 (P0-6): the ideas the caregiver had ADOPTED at a snapshot (in the care plan after that apply).
 * Never the generated list: an unseen, unselected or gate-refused idea can't be "neglected". Snapshots from before
 * migration 086 carry an empty lineage, so they never count.
 */
function adoptedIds(snapshot: { recommendationLineage?: { inPlan?: string[] } | null }): string[] {
  return snapshot.recommendationLineage?.inPlan ?? [];
}

function persistentIdsAcross<T extends { recommendationLineage?: { inPlan?: string[] } | null }>(
  snapshots: T[],
): string[] {
  if (snapshots.length === 0) return [];
  const sets = snapshots.map((s) => new Set(adoptedIds(s)));
  return Array.from(sets[0]).filter((id) => sets.every((set) => set.has(id)));
}

async function recordSignalSnapshot(
  storage: IStorage,
  childId: number,
  source: CrisisEvaluationSource,
  input: CrisisPatternInput,
): Promise<void> {
  const actionPatternIds = input.patterns.filter((p) => p.severity === "action").map((p) => p.patternId);
  await storage.insertCrisisSignalSnapshot({
    childId,
    source,
    windowDays: WINDOW_DAYS,
    patternIds: input.patterns.map((p) => p.patternId),
    actionPatternIds,
    recommendationIds: [],
    abcEventCount: input.metricsDigest.abcEventCount,
    tabletSummary: {},
  });
}

function recordOutcomes(result: CrisisEvaluationResult): void {
  const firedTypes = new Set(result.triggered.map((t) => t.triggerType));
  const suppressedTypes = new Set(result.suppressed.map((t) => t.triggerType));
  for (const row of result.evaluated) {
    if (firedTypes.has(row.triggerType)) {
      recordCrisisOutcome(row.triggerType, "fired");
    } else if (suppressedTypes.has(row.triggerType)) {
      recordCrisisOutcome(row.triggerType, "suppressed");
    } else {
      recordCrisisOutcome(row.triggerType, "none");
    }
  }
}

export async function evaluateCrisisTriggers(
  input: CrisisEvaluationInput,
  storage: IStorage,
): Promise<CrisisEvaluationResult> {
  return withSpan(
    "crisis.evaluate",
    crisisChildSpanAttrs(input.childId),
    async () => {
      // Wall time of the whole evaluation, failures included: the baseline AUX-95/AUX-118 compare
      // against, and an "error" outcome that does not depend on span metrics being enabled.
      const startedAt = performance.now();
      let result: CrisisEvaluationResult;
      try {
        result = await evaluateCrisisTriggersInner(input, storage);
      } catch (err) {
        recordCrisisEvaluationDuration(performance.now() - startedAt, "error");
        throw err;
      }
      recordCrisisEvaluationDuration(performance.now() - startedAt, result.triggered.length > 0 ? "fired" : "none");
      recordCrisisEvaluation({
        fired: result.triggered.length,
        suppressed: result.suppressed.length,
      });
      recordOutcomes(result);
      return result;
    },
  );
}

async function evaluateCrisisTriggersInner(
  input: CrisisEvaluationInput,
  storage: IStorage,
): Promise<CrisisEvaluationResult> {
  const now = input.now ?? new Date();
  const { childId } = input;

  const triggered: FiredCrisisEvent[] = [];
  const suppressed: SuppressedTrigger[] = [];
  const evaluated: CrisisEvaluationResult["evaluated"] = [];

  const { activeSuppression, outcomeSnapshots, signalSnapshots, lastCompletions, crisisInput, activePlanIds } =
    await withSpan("crisis.evaluate.load", crisisChildSpanAttrs(childId), async () => {
      const suppressionRules = await storage.getCrisisSuppressionRules(childId);
      const active = new Map(
        suppressionRules
          .filter((r) => new Date(r.suppressedUntil as Date) > now)
          .map((r) => [r.triggerType as CrisisTriggerType, new Date(r.suppressedUntil as Date)]),
      );
      const outcomes = await storage.listOutcomeSnapshots(childId, 8);
      const signals = await storage.listCrisisSignalSnapshots(childId, 8);
      const completions = await storage.getLastCompletionsByChild(childId);
      // Package 2 review: snapshots are written only on apply, so neglect also requires the idea in the plan NOW.
      const planItems = await storage.listCarePlanItems(childId);
      const planIds = new Set(
        planItems.filter((item) => item.status === "active" && item.interventionId).map((item) => item.interventionId as string),
      );
      const patternInput = await loadCrisisPatternInput(storage, childId, WINDOW_DAYS, now);
      return {
        activePlanIds: planIds,
        activeSuppression: active,
        outcomeSnapshots: outcomes,
        signalSnapshots: signals,
        lastCompletions: completions,
        crisisInput: patternInput,
      };
    });

  const recs = crisisInput;

  if (recs.metricsDigest.eventsTruncated) {
    recordCrisisEvalTruncatedInput();
    evaluated.push({
      triggerType: "pattern_threshold",
      checked: true,
      reason: `Pipeline input truncated (${recs.metricsDigest.eventsLoadedAbc ?? "?"}/${recs.metricsDigest.eventsInWindowAbc ?? "?"} ABC)`,
    });
  }

  await withSpan("crisis.evaluate.pattern_threshold", crisisChildSpanAttrs(childId), async () => {
    const triggerType: CrisisTriggerType = "pattern_threshold";
    const suppressedUntil = activeSuppression.get(triggerType);

    if (suppressedUntil) {
      suppressed.push({ triggerType, suppressedUntil });
      evaluated.push({
        triggerType,
        checked: false,
        reason: `Suppressed until ${suppressedUntil.toISOString()}`,
      });
      return;
    }

    const actionPatterns = recs.patterns.filter((p) => p.severity === "action");

    if (actionPatterns.length > 0) {
      const recentTwo = signalSnapshots.slice(0, 2);
      const persistentPatternIds = actionPatterns
        .filter(
          (p) =>
            recentTwo.length >= 2 &&
            recentTwo.every((s) => (s.actionPatternIds ?? []).includes(p.patternId)),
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
            windowDays: WINDOW_DAYS,
            signalSnapshotIds: recentTwo.map((s) => s.id),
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
          reason: "Action patterns present but not yet persistent across 2 analysis windows",
        });
      }
    } else {
      evaluated.push({ triggerType, checked: true, reason: "No action-severity patterns" });
    }
  });

  await withSpan("crisis.evaluate.neglect", crisisChildSpanAttrs(childId), async () => {
    const triggerType: CrisisTriggerType = "recommendation_neglect";
    const suppressedUntil = activeSuppression.get(triggerType);

    if (suppressedUntil) {
      suppressed.push({ triggerType, suppressedUntil });
      evaluated.push({
        triggerType,
        checked: false,
        reason: `Suppressed until ${suppressedUntil.toISOString()}`,
      });
      return;
    }

    if (outcomeSnapshots.length >= MIN_PERSISTENT_SNAPSHOTS) {
      const freshnessDate = new Date(now.getTime() - MAX_SNAPSHOT_AGE_DAYS * 86_400_000);
      const freshSnapshots = outcomeSnapshots.filter(
        (s) => new Date(s.snapshotAt as Date) >= freshnessDate,
      );

      if (freshSnapshots.length >= MIN_PERSISTENT_SNAPSHOTS) {
        const recentPersistent = persistentIdsAcross(freshSnapshots.slice(0, MIN_PERSISTENT_SNAPSHOTS)).filter((id) =>
          activePlanIds.has(id),
        );
        const neglectedWithAge = recentPersistent
          .map((id) => {
            const firstSeenSnapshot = [...freshSnapshots]
              .reverse()
              .find((s) => adoptedIds(s).includes(id));
            const firstSeenAt = firstSeenSnapshot
              ? new Date(firstSeenSnapshot.snapshotAt as Date)
              : now;
            const completedAt = lastCompletions[id];
            const completedAfterRecommendation =
              completedAt != null && new Date(completedAt).getTime() >= firstSeenAt.getTime();
            return {
              id,
              firstSeenAt,
              daysSince: daysBetween(now, firstSeenAt),
              neglected: !completedAfterRecommendation,
            };
          })
          .filter((item) => item.neglected && item.daysSince >= NEGLECT_THRESHOLD_DAYS);

        if (neglectedWithAge.length > 0) {
          const daysSince = Math.max(...neglectedWithAge.map((item) => item.daysSince));
          const oldestNeglected = neglectedWithAge.reduce((oldest, item) =>
            item.firstSeenAt < oldest.firstSeenAt ? item : oldest,
          );
          triggered.push({
            triggerType,
            severity: neglectSeverity(daysSince),
            triggerPayload: {
              interventionIds: neglectedWithAge.map((item) => item.id),
              daysSinceRecommended: daysSince,
              firstSeenAt: oldestNeglected.firstSeenAt.toISOString(),
              completionCount: 0,
            },
          });
          evaluated.push({
            triggerType,
            checked: true,
            reason: `${neglectedWithAge.length} intervention(s) neglected for ${daysSince} days`,
          });
        } else {
          evaluated.push({
            triggerType,
            checked: true,
            reason: `No persistent unaddressed recommendations older than ${NEGLECT_THRESHOLD_DAYS} days`,
          });
        }
      } else {
        evaluated.push({
          triggerType,
          checked: true,
          reason: "Insufficient fresh snapshot history for neglect detection",
        });
      }
    } else {
      evaluated.push({ triggerType, checked: true, reason: "Fewer than 2 snapshots available" });
    }
  });

  return { triggered, suppressed, evaluated };
}

export async function persistNewCrisisTriggers(
  childId: number,
  result: CrisisEvaluationResult,
  storage: IStorage,
  onInserted?: (event: Awaited<ReturnType<IStorage["insertCrisisEvent"]>>) => Promise<void>,
): Promise<number> {
  return withSpan("crisis.evaluate.persist", crisisChildSpanAttrs(childId), async () => {
    let fired = 0;
    for (const trigger of result.triggered) {
      const existing = await storage.getOpenCrisisEvent(childId, trigger.triggerType);
      if (existing) continue;

      let event: Awaited<ReturnType<IStorage["insertCrisisEvent"]>>;
      try {
        event = await storage.insertCrisisEvent({
          childId,
          triggerType: trigger.triggerType,
          severity: trigger.severity,
          triggerPayload: trigger.triggerPayload,
        });
      } catch (err) {
        // F-7: another evaluation opened this event first (idx_ce_one_open_per_trigger). It is open and its alert is
        // that evaluation's; go on with this child's other triggers. Any other error still throws.
        if (pgErrorCode(err) === PG_UNIQUE_VIOLATION) continue;
        throw err;
      }
      if (onInserted) await onInserted(event);
      fired++;
    }
    return fired;
  });
}

export async function runCrisisEvaluationForChild(
  storage: IStorage,
  childId: number,
  source: CrisisEvaluationSource = "sweep",
  onInserted?: (event: Awaited<ReturnType<IStorage["insertCrisisEvent"]>>) => Promise<void>,
): Promise<number> {
  const crisisInput = await loadCrisisPatternInput(storage, childId, WINDOW_DAYS);
  await recordSignalSnapshot(storage, childId, source, crisisInput);
  const result = await evaluateCrisisTriggers({ childId }, storage);
  return persistNewCrisisTriggers(childId, result, storage, onInserted);
}
