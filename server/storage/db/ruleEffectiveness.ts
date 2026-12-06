/**
 * Plan 2.2 storage (docs/behavior/RULE_EFFECTIVENESS.md). Reads are uncapped, unlike the list readers, so no count
 * is silently truncated. Writes are insert-only: a stored week is never updated.
 */
import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import {
  behaviorEvents,
  carePlanItems,
  childProfiles,
  interventionCompletions,
  outcomeSnapshots,
  ruleEffectivenessFlags,
  ruleEffectivenessWeekly,
} from "@shared/schema";
import type { ChildInput, WeeklyRow } from "@shared/behavior/ruleEffectiveness";
import { RuleEffectiveness } from "@shared/behavior/ruleEffectiveness";
import { BEHAVIOR_MAINTENANCE_ADVISORY_NS } from "../../behaviorSafetyFlags";
import { requireDatabase } from "../helpers";
import type { NewRuleEffectivenessFlag } from "../types";
import { pgLockAcquired } from "./behavior";

/** Advisory key under the behavior maintenance namespace (1 is the apply-idempotency cleanup). */
const RULE_EFFECTIVENESS_LOCK_KEY = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function listRuleEffectivenessInputs(since: Date): Promise<ChildInput[]> {
  const db = requireDatabase();
  const items = await db
    .select({ item: carePlanItems, householdId: childProfiles.userId })
    .from(carePlanItems)
    .innerJoin(childProfiles, eq(childProfiles.id, carePlanItems.childId))
    .where(and(isNotNull(carePlanItems.sourceRuleId), isNotNull(carePlanItems.appliedAt), gte(carePlanItems.appliedAt, since)));
  const snapshotChildren = await db
    .selectDistinct({ childId: outcomeSnapshots.childId, householdId: childProfiles.userId })
    .from(outcomeSnapshots)
    .innerJoin(childProfiles, eq(childProfiles.id, outcomeSnapshots.childId))
    .where(gte(outcomeSnapshots.snapshotAt, since));

  const households = new Map<number, number>();
  for (const r of items) if (r.householdId != null) households.set(r.item.childId, r.householdId);
  for (const r of snapshotChildren) if (r.householdId != null) households.set(r.childId, r.householdId);
  const childIds = [...households.keys()];
  if (childIds.length === 0) return [];

  const [completions, snapshots, highEvents] = await Promise.all([
    db
      .select({ childId: interventionCompletions.childId, interventionId: interventionCompletions.interventionId, completedAt: interventionCompletions.completedAt })
      .from(interventionCompletions)
      .where(and(inArray(interventionCompletions.childId, childIds), gte(interventionCompletions.completedAt, since))),
    db
      .select()
      .from(outcomeSnapshots)
      .where(and(inArray(outcomeSnapshots.childId, childIds), gte(outcomeSnapshots.snapshotAt, since))),
    db
      .select({ childId: behaviorEvents.childId, occurredAt: behaviorEvents.occurredAt })
      .from(behaviorEvents)
      .where(
        and(
          inArray(behaviorEvents.childId, childIds),
          eq(behaviorEvents.severity, "high"),
          gte(behaviorEvents.occurredAt, new Date(since.getTime() - RuleEffectiveness.maturityDays * DAY_MS)),
        ),
      ),
  ]);

  return childIds.map((childId) => ({
    childId,
    householdId: households.get(childId)!,
    items: items
      .filter((r) => r.item.childId === childId)
      .map(({ item }) => ({
        childId,
        householdId: households.get(childId)!,
        ruleId: item.sourceRuleId!,
        interventionId: item.interventionId ?? item.sourceRuleId!.split("→")[1],
        patternId: item.sourcePatternId ?? item.sourceRuleId!.split("→")[0],
        rulesetVersion: item.rulesetVersion,
        appliedAt: item.appliedAt!,
        reviewDate: item.reviewDate ?? null,
      })),
    completions: completions.filter((c) => c.childId === childId).map(({ interventionId, completedAt }) => ({ interventionId, completedAt })),
    snapshots: snapshots
      .filter((s) => s.childId === childId)
      .map((s) => ({ snapshotAt: s.snapshotAt, patternIds: s.patternIds, displayedRecommendationIds: s.recommendationLineage?.displayed ?? [], rulesetVersion: s.rulesetVersion })),
    highSeverityAt: highEvents.filter((e) => e.childId === childId).map((e) => e.occurredAt),
  }));
}

/** Inserts new closed weeks (revision 1) and flags; existing rows are left as they are. One run at a time. */
export async function recordRuleEffectiveness(weeks: WeeklyRow[], flags: NewRuleEffectivenessFlag[]) {
  const db = requireDatabase();
  return db.transaction(async (tx) => {
    const lock = await tx.execute(
      sql`SELECT pg_try_advisory_xact_lock(${BEHAVIOR_MAINTENANCE_ADVISORY_NS}, ${RULE_EFFECTIVENESS_LOCK_KEY}) AS locked`,
    );
    if (!pgLockAcquired(lock)) return { locked: false, weeksInserted: 0, flagsInserted: 0 };
    const insertedWeeks =
      weeks.length === 0
        ? []
        : await tx
            .insert(ruleEffectivenessWeekly)
            .values(weeks.map((w) => ({ ...w, revision: 1 })))
            .onConflictDoNothing()
            .returning({ id: ruleEffectivenessWeekly.id });
    const insertedFlags =
      flags.length === 0
        ? []
        : await tx.insert(ruleEffectivenessFlags).values(flags).onConflictDoNothing().returning({ id: ruleEffectivenessFlags.id });
    return { locked: true, weeksInserted: insertedWeeks.length, flagsInserted: insertedFlags.length };
  });
}

/** Stored weeks, the highest revision of each (ruleset_version, rule_id, applied_week). */
export async function listRuleEffectivenessWeeks(): Promise<WeeklyRow[]> {
  const db = requireDatabase();
  const rows = await db
    .selectDistinctOn([ruleEffectivenessWeekly.rulesetVersion, ruleEffectivenessWeekly.ruleId, ruleEffectivenessWeekly.appliedWeek])
    .from(ruleEffectivenessWeekly)
    .orderBy(
      ruleEffectivenessWeekly.rulesetVersion,
      ruleEffectivenessWeekly.ruleId,
      ruleEffectivenessWeekly.appliedWeek,
      desc(ruleEffectivenessWeekly.revision),
    );
  return rows.map(({ id: _id, revision: _r, revisionReason: _rr, computedAt: _c, ...row }) => row);
}

export async function listRuleEffectivenessFlags() {
  const db = requireDatabase();
  return db.select().from(ruleEffectivenessFlags).orderBy(desc(ruleEffectivenessFlags.windowEnd), ruleEffectivenessFlags.ruleId);
}
