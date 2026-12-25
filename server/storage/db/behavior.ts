import {
  carePlanItems,
  interventionCompletions,
  outcomeSnapshots,
  tabletEvents,
  behaviorEvents,
  learnerProfiles,
  skillTargets,
  skillSessionLogs,
  childProfiles,
  behaviorApplyIdempotency,
  carePlanReplaceAudit,
  caregiverOutcomeReports,
  type LearnerProfileRow,
  type InsertLearnerProfile,
  type SkillTargetRow,
  type SkillSessionLogRow,
  type CarePlanItem,
  type InsertCarePlanItem,
  type InsertInterventionCompletion,
  type InterventionCompletion,
  type InsertOutcomeSnapshot,
  type OutcomeSnapshot,
  type TabletEvent,
  type InsertTabletEvent,
  type BehaviorEvent,
  type InsertBehaviorEvent,
  type InsertCrisisEvent,
  type InsertCrisisSignalSnapshot,
  type CrisisTriggerType,
  type TherapistInvite,
  outboxEvents,
  crisisEvents,
} from "@shared/schema";
import { EMPTY_RECOMMENDATION_LINEAGE } from "@shared/behavior/feedbackContract";
import { normalizeTagsForStorage } from "@shared/behavior/normalize";
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { CarePlanPatchItem } from "@shared/behavior/carePlanPatch";
import * as phase4Db from "../../phase4StorageCore";
import {
  buildBehaviorCreatedOutbox,
  buildCommunicationTapOutbox,
  buildCrisisFiredOutbox,
} from "../../events/outboxEnvelopes";
import type { BehaviorEventListOptions, IStorage } from "../types";
import { requireDatabase } from "../helpers";
import { catalogVersionFromPayload, withAacShadow } from "./aacDualWrite";
import { DuplicateApplyIdempotencyError } from "../duplicateApply";
import { BEHAVIOR_MAINTENANCE_ADVISORY_NS, getBehaviorPipelineMaxEvents } from "../../behaviorSafetyFlags";
import { recordBehaviorAbcCreated, recordBehaviorInterventionCompleted } from "../../observability/metrics";

function listLimit(options?: BehaviorEventListOptions): number {
  const max = options?.forPipeline ? getBehaviorPipelineMaxEvents() : 200;
  const fallback = options?.forPipeline ? Math.min(200, max) : 50;
  return Math.max(1, Math.min(max, options?.limit ?? fallback));
}

function carePlanAuditSnapshot(items: CarePlanItem[]) {
  return items.map((item) => ({
    id: item.id,
    interventionId: item.interventionId,
    goalText: item.goalText,
    sourceRuleId: item.sourceRuleId,
    source: item.source,
  }));
}

async function bumpBehaviorDataRevision(
  tx: Pick<ReturnType<typeof requireDatabase>, "update">,
  childId: number,
): Promise<void> {
  await tx
    .update(childProfiles)
    .set({ behaviorDataRevision: sql`${childProfiles.behaviorDataRevision} + 1` })
    .where(eq(childProfiles.id, childId));
}

// Domain: behavior (DatabaseStorage)
export async function listCarePlanItems(childId: number): Promise<CarePlanItem[]> {
  const database = requireDatabase();
  return await database
    .select()
    .from(carePlanItems)
    .where(eq(carePlanItems.childId, childId))
    .orderBy(asc(carePlanItems.reviewDate), asc(carePlanItems.id));
}

export async function replaceCarePlanItems(
  childId: number,
  items: InsertCarePlanItem[],
  audit?: { actorUserId: number },
): Promise<CarePlanItem[]> {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    const prior = await tx.select().from(carePlanItems).where(eq(carePlanItems.childId, childId));
    const priorIds = prior.map((item) => item.id);
    // D1: before the items go (and any ON DELETE SET NULL key clears it), each report keeps the item it was about.
    if (priorIds.length > 0) {
      await tx
        .update(caregiverOutcomeReports)
        .set({ previousPlanItemId: sql`${caregiverOutcomeReports.carePlanItemId}`, carePlanItemId: null })
        .where(and(eq(caregiverOutcomeReports.childId, childId), inArray(caregiverOutcomeReports.carePlanItemId, priorIds)));
    }
    await tx.delete(carePlanItems).where(eq(carePlanItems.childId, childId));
    let inserted: CarePlanItem[] = [];
    if (items.length > 0) {
      inserted = await tx
        .insert(carePlanItems)
        .values(items.map((item) => ({ ...item, childId })))
        .returning();
    }
    if (audit) {
      if (!Number.isInteger(audit.actorUserId) || audit.actorUserId < 1) {
        throw new Error("care_plan_replace_audit_actor_required");
      }
      const [record] = await tx
        .insert(carePlanReplaceAudit)
        .values({
          childId,
          actorUserId: audit.actorUserId,
          priorItemCount: prior.length,
          newItemCount: inserted.length,
          priorItemsJson: carePlanAuditSnapshot(prior),
          newItemsJson: carePlanAuditSnapshot(inserted),
        })
        .returning({ id: carePlanReplaceAudit.id });
      // D1: the reports stamped above name this replace, so the caregiver sees which plan they came from.
      if (priorIds.length > 0) {
        await tx
          .update(caregiverOutcomeReports)
          .set({ previousPlanReplaceId: record.id })
          .where(
            and(
              eq(caregiverOutcomeReports.childId, childId),
              isNull(caregiverOutcomeReports.previousPlanReplaceId),
              inArray(caregiverOutcomeReports.previousPlanItemId, priorIds),
            ),
          );
      }
    }
    await bumpBehaviorDataRevision(tx, childId);
    return inserted;
  });
}

export async function appendCarePlanItems(childId: number, items: CarePlanPatchItem[]): Promise<CarePlanItem[]> {
  if (items.length === 0) return [];
  const database = requireDatabase();
  const now = new Date();
  const rows = await database
    .insert(carePlanItems)
    .values(
      items.map((item) => ({
        childId,
        goalText: item.goalText,
        reviewDate: item.reviewDate,
        notes: null,
        status: item.status,
        source: item.source,
        interventionId: item.interventionId,
        sourcePatternId: item.sourcePatternId,
        sourceRuleId: item.sourceRuleId,
        appliedAt: now,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .returning();
  return rows;
}

export async function completeCarePlanItem(childId: number, itemId: number): Promise<CarePlanItem | undefined> {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    const [row] = await tx
      .update(carePlanItems)
      .set({ status: "completed", updatedAt: new Date() })
      .where(and(eq(carePlanItems.id, itemId), eq(carePlanItems.childId, childId), eq(carePlanItems.status, "active")))
      .returning();
    if (row) await bumpBehaviorDataRevision(tx, childId);
    return row;
  });
}

export async function applyCarePlanWithOutcomeSnapshot(
  childId: number,
  items: CarePlanPatchItem[],
  snapshot: InsertOutcomeSnapshot,
  options?: { idempotencyKey?: string },
): Promise<CarePlanItem[]> {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    if (options?.idempotencyKey) {
      const claimed = await tx
        .insert(behaviorApplyIdempotency)
        .values({ childId, idempotencyKey: options.idempotencyKey })
        .onConflictDoNothing({
          target: [behaviorApplyIdempotency.childId, behaviorApplyIdempotency.idempotencyKey],
        })
        .returning({ id: behaviorApplyIdempotency.id });
      if (claimed.length === 0) {
        throw new DuplicateApplyIdempotencyError(options.idempotencyKey);
      }
    }
    let inserted: CarePlanItem[] = [];
    if (items.length > 0) {
      const now = new Date();
      inserted = await tx
        .insert(carePlanItems)
        .values(
          items.map((item) => ({
            childId,
            goalText: item.goalText,
            reviewDate: item.reviewDate,
            notes: null,
            status: item.status,
            source: item.source,
            interventionId: item.interventionId,
            sourcePatternId: item.sourcePatternId,
            sourceRuleId: item.sourceRuleId,
            rulesetVersion: snapshot.rulesetVersion ?? null,
            appliedAt: now,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .returning();
    }
    await tx.insert(outcomeSnapshots).values({
      childId,
      windowDays: snapshot.windowDays,
      patternIds: snapshot.patternIds,
      severityCounts: snapshot.severityCounts,
      abcEventCount: snapshot.abcEventCount,
      recommendationIds: snapshot.recommendationIds,
      recommendationLineage: snapshot.recommendationLineage ?? EMPTY_RECOMMENDATION_LINEAGE,
      adherence7d: snapshot.adherence7d ?? null,
      rulesetVersion: snapshot.rulesetVersion ?? null,
    });
    await bumpBehaviorDataRevision(tx, childId);
    return inserted;
  });
}

export async function recordInterventionCompletion(
  childId: number,
  completion: Omit<InsertInterventionCompletion, "childId">,
): Promise<InterventionCompletion> {
  const database = requireDatabase();
  const completedAt = completion.completedAt ?? new Date();
  return await database.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(interventionCompletions)
      .values({
        childId,
        interventionId: completion.interventionId,
        completedAt,
        source: completion.source ?? "manual",
        carePlanItemId: completion.carePlanItemId ?? null,
        notes: completion.notes ?? null,
      })
      .onConflictDoNothing({
        target: [
          interventionCompletions.childId,
          interventionCompletions.interventionId,
          interventionCompletions.completedAt,
        ],
      })
      .returning();

    const row = inserted
      ? inserted
      : (
          await tx
            .select()
            .from(interventionCompletions)
            .where(
              and(
                eq(interventionCompletions.childId, childId),
                eq(interventionCompletions.interventionId, completion.interventionId),
                eq(interventionCompletions.completedAt, completedAt),
              ),
            )
            .limit(1)
        )[0];
    if (!row) {
      throw new Error("Completion insert conflicted but no existing completion was found.");
    }
    if (inserted) {
      await bumpBehaviorDataRevision(tx, childId);
      recordBehaviorInterventionCompleted();
    }
    return row;
  });
}

/** READY-1 §1: see IStorage. A transaction lock per child and idea makes the check and the insert one step. */
export async function recordInterventionCompletionOnce(
  childId: number,
  completion: Omit<InsertInterventionCompletion, "childId">,
  restMs: number,
): Promise<{ completion: InterventionCompletion; duplicate: boolean }> {
  const database = requireDatabase();
  const completedAt = completion.completedAt ?? new Date();
  return await database.transaction(async (tx) => {
    const lockKey = `intervention_completion:${childId}:${completion.interventionId}`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
    const [recent] = await tx
      .select()
      .from(interventionCompletions)
      .where(
        and(
          eq(interventionCompletions.childId, childId),
          eq(interventionCompletions.interventionId, completion.interventionId),
          gte(interventionCompletions.completedAt, new Date(completedAt.getTime() - restMs)),
          lte(interventionCompletions.completedAt, new Date(completedAt.getTime() + restMs)),
        ),
      )
      .orderBy(desc(interventionCompletions.completedAt))
      .limit(1);
    if (recent) return { completion: recent, duplicate: true };

    const [inserted] = await tx
      .insert(interventionCompletions)
      .values({
        childId,
        interventionId: completion.interventionId,
        completedAt,
        source: completion.source ?? "manual",
        carePlanItemId: completion.carePlanItemId ?? null,
        notes: completion.notes ?? null,
      })
      .returning();
    await bumpBehaviorDataRevision(tx, childId);
    recordBehaviorInterventionCompleted();
    return { completion: inserted, duplicate: false };
  });
}

export async function getLastCompletionsByChild(childId: number): Promise<Record<string, Date>> {
  const database = requireDatabase();
  const rows = await database
    .select({
      interventionId: interventionCompletions.interventionId,
      lastAt: sql<Date>`MAX(${interventionCompletions.completedAt})`,
    })
    .from(interventionCompletions)
    .where(eq(interventionCompletions.childId, childId))
    .groupBy(interventionCompletions.interventionId);

  return Object.fromEntries(rows.map((r) => [r.interventionId, new Date(r.lastAt)]));
}

export async function getCompletionsSince(childId: number, since: Date): Promise<InterventionCompletion[]> {
  const database = requireDatabase();
  return await database
    .select()
    .from(interventionCompletions)
    .where(and(eq(interventionCompletions.childId, childId), gte(interventionCompletions.completedAt, since)))
    .orderBy(desc(interventionCompletions.completedAt), desc(interventionCompletions.id));
}

export async function insertOutcomeSnapshot(childId: number, snapshot: InsertOutcomeSnapshot): Promise<void> {
  const database = requireDatabase();
  await database.insert(outcomeSnapshots).values({
    childId,
    windowDays: snapshot.windowDays,
    patternIds: snapshot.patternIds,
    severityCounts: snapshot.severityCounts,
    abcEventCount: snapshot.abcEventCount,
    recommendationIds: snapshot.recommendationIds,
    recommendationLineage: snapshot.recommendationLineage ?? EMPTY_RECOMMENDATION_LINEAGE,
    adherence7d: snapshot.adherence7d ?? null,
    rulesetVersion: snapshot.rulesetVersion ?? null,
  });
}

export async function listOutcomeSnapshots(childId: number, limit = 50): Promise<OutcomeSnapshot[]> {
  const database = requireDatabase();
  const safeLimit = Math.max(1, Math.min(200, limit));
  return await database
    .select()
    .from(outcomeSnapshots)
    .where(eq(outcomeSnapshots.childId, childId))
    .orderBy(desc(outcomeSnapshots.snapshotAt), desc(outcomeSnapshots.id))
    .limit(safeLimit);
}

export async function ingestTabletEvents(childId: number, events: InsertTabletEvent[]): Promise<{ accepted: number; deduped: number }> {
  if (events.length === 0) return { accepted: 0, deduped: 0 };
  const database = requireDatabase();

  return await database.transaction(async (tx) => {
    let accepted = 0;
    let deduped = 0;

    for (const e of events) {
      const [row] = await tx
        .insert(tabletEvents)
        .values({
          childId,
          clientEventId: e.clientEventId,
          eventType: e.eventType as TabletEvent["eventType"],
          payload: e.payload as Record<string, unknown>,
          occurredAt: e.occurredAt as unknown as Date,
        })
        .onConflictDoNothing({ target: tabletEvents.clientEventId })
        .returning();

      if (!row) {
        deduped += 1;
        continue;
      }

      accepted += 1;
      if (row.eventType === "communication_tap") {
        const { insert } = buildCommunicationTapOutbox(row);
        await tx.insert(outboxEvents).values(insert);
      }

      const catalogVersion = catalogVersionFromPayload(e.payload);
      await withAacShadow("tablet_events", "insert", async () => {
        await tx.execute(sql`
          INSERT INTO aac.tablet_events (
            child_id, client_event_id, event_type, payload, occurred_at, catalog_version
          ) VALUES (
            ${childId},
            ${e.clientEventId},
            ${e.eventType},
            ${JSON.stringify(e.payload)}::jsonb,
            ${e.occurredAt}::timestamptz,
            ${catalogVersion}
          )
          ON CONFLICT DO NOTHING
        `);
      });
    }

    if (accepted > 0) {
      await bumpBehaviorDataRevision(tx, childId);
    }
    return { accepted, deduped };
  });
}

export async function listTabletEvents(
  childId: number,
  options?: BehaviorEventListOptions & { eventType?: TabletEvent["eventType"] },
): Promise<TabletEvent[]> {
  const database = requireDatabase();
  const limit = listLimit(options);
  const offset = options?.cursorOccurredAt ? 0 : Math.max(0, options?.offset ?? 0);
  const eventType = options?.eventType ?? null;

  const filters = [eq(tabletEvents.childId, childId)];
  if (eventType) filters.push(eq(tabletEvents.eventType, eventType));
  if (options?.since) filters.push(gte(tabletEvents.occurredAt, options.since));
  if (options?.until) filters.push(lte(tabletEvents.occurredAt, options.until));
  if (options?.cursorOccurredAt != null && options.cursorId != null) {
    const cursor = or(
      lt(tabletEvents.occurredAt, options.cursorOccurredAt),
      and(eq(tabletEvents.occurredAt, options.cursorOccurredAt), lt(tabletEvents.id, options.cursorId)),
    );
    if (cursor) filters.push(cursor);
  }

  return await database
    .select()
    .from(tabletEvents)
    .where(and(...filters))
    .orderBy(desc(tabletEvents.occurredAt), desc(tabletEvents.id))
    .limit(limit)
    .offset(offset);
}

export async function createBehaviorEvent(event: InsertBehaviorEvent): Promise<BehaviorEvent> {
  const database = requireDatabase();
  const contextTags = normalizeTagsForStorage(
    Array.isArray(event.contextTags)
      ? Array.from(event.contextTags as ArrayLike<unknown>, (t) => String(t))
      : [],
  );
  return await database.transaction(async (tx) => {
    const [row] = await tx
      .insert(behaviorEvents)
      .values({
        childId: event.childId,
        antecedent: event.antecedent,
        behavior: event.behavior,
        consequence: event.consequence,
        severity: (event.severity as BehaviorEvent["severity"]) ?? "medium",
        contextTags,
        notes: event.notes ?? null,
        occurredAt: event.occurredAt as unknown as Date,
      })
      .returning();
    const { insert } = buildBehaviorCreatedOutbox(row);
    await tx.insert(outboxEvents).values(insert);
    await bumpBehaviorDataRevision(tx, event.childId);
    recordBehaviorAbcCreated(row.severity);
    return row;
  });
}

export async function listBehaviorEvents(
  childId: number,
  options?: BehaviorEventListOptions & { severity?: BehaviorEvent["severity"] },
): Promise<BehaviorEvent[]> {
  const database = requireDatabase();
  const limit = listLimit(options);
  const offset = options?.cursorOccurredAt ? 0 : Math.max(0, options?.offset ?? 0);
  const severity = options?.severity ?? null;

  const filters = [eq(behaviorEvents.childId, childId)];
  if (severity) filters.push(eq(behaviorEvents.severity, severity));
  if (options?.since) filters.push(gte(behaviorEvents.occurredAt, options.since));
  if (options?.until) filters.push(lte(behaviorEvents.occurredAt, options.until));
  if (options?.cursorOccurredAt != null && options.cursorId != null) {
    const cursor = or(
      lt(behaviorEvents.occurredAt, options.cursorOccurredAt),
      and(eq(behaviorEvents.occurredAt, options.cursorOccurredAt), lt(behaviorEvents.id, options.cursorId)),
    );
    if (cursor) filters.push(cursor);
  }

  return await database
    .select()
    .from(behaviorEvents)
    .where(and(...filters))
    .orderBy(desc(behaviorEvents.occurredAt), desc(behaviorEvents.id))
    .limit(limit)
    .offset(offset);
}

export async function countBehaviorEventsInWindow(
  childId: number,
  since: Date,
  until: Date,
): Promise<number> {
  const database = requireDatabase();
  const [row] = await database
    .select({ count: sql<number>`count(*)::int` })
    .from(behaviorEvents)
    .where(
      and(
        eq(behaviorEvents.childId, childId),
        gte(behaviorEvents.occurredAt, since),
        lte(behaviorEvents.occurredAt, until),
      ),
    );
  return row?.count ?? 0;
}

export async function countTabletEventsInWindow(
  childId: number,
  since: Date,
  until: Date,
): Promise<number> {
  const database = requireDatabase();
  const [row] = await database
    .select({ count: sql<number>`count(*)::int` })
    .from(tabletEvents)
    .where(
      and(
        eq(tabletEvents.childId, childId),
        gte(tabletEvents.occurredAt, since),
        lte(tabletEvents.occurredAt, until),
      ),
    );
  return row?.count ?? 0;
}

export function pgLockAcquired(raw: unknown): boolean {
  const rows = Array.isArray(raw)
    ? (raw as Array<Record<string, unknown>>)
    : ((raw as { rows?: Array<Record<string, unknown>> }).rows ?? []);
  const value = rows[0]?.locked;
  return value === true || value === "t" || value === "true";
}

/**
 * MI-3: lock, delete and release on one connection. A transaction lock is released by Postgres at
 * commit or rollback; a session lock taken and released in separate pool calls can leak on an idle
 * connection and silently stop every later run.
 */
export async function cleanupExpiredApplyIdempotency(olderThan: Date): Promise<number> {
  const database = requireDatabase();
  return database.transaction(async (tx) => {
    const lockRaw = await tx.execute(
      sql`SELECT pg_try_advisory_xact_lock(${BEHAVIOR_MAINTENANCE_ADVISORY_NS}, 1) AS locked`,
    );
    if (!pgLockAcquired(lockRaw)) return 0;
    const deleted = await tx
      .delete(behaviorApplyIdempotency)
      .where(lt(behaviorApplyIdempotency.appliedAt, olderThan))
      .returning({ id: behaviorApplyIdempotency.id });
    return deleted.length;
  });
}

export async function getLearnerProfile(childId: number): Promise<LearnerProfileRow | undefined> {
  const database = requireDatabase();
  const [row] = await database.select().from(learnerProfiles).where(eq(learnerProfiles.childId, childId)).limit(1);
  return row;
}

export async function upsertLearnerProfile(
  childId: number,
  profile: Omit<InsertLearnerProfile, "childId">,
): Promise<LearnerProfileRow> {
  const database = requireDatabase();
  const [row] = await database
    .insert(learnerProfiles)
    .values({ childId, ...profile, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: learnerProfiles.childId,
      set: { ...profile, updatedAt: new Date() },
    })
    .returning();
  await database
    .update(childProfiles)
    .set({ behaviorDataRevision: sql`${childProfiles.behaviorDataRevision} + 1` })
    .where(eq(childProfiles.id, childId));
  return row;
}

export async function listSkillTargets(childId: number): Promise<SkillTargetRow[]> {
  const database = requireDatabase();
  return database
    .select()
    .from(skillTargets)
    .where(and(eq(skillTargets.childId, childId), isNull(skillTargets.archivedAt)))
    .orderBy(asc(skillTargets.id));
}

export async function listSkillSessionLogs(childId: number, options?: { limit?: number }): Promise<SkillSessionLogRow[]> {
  const database = requireDatabase();
  const limit = Math.max(1, Math.min(200, options?.limit ?? 200));
  return database
    .select()
    .from(skillSessionLogs)
    .where(eq(skillSessionLogs.childId, childId))
    .orderBy(desc(skillSessionLogs.occurredAt), desc(skillSessionLogs.id))
    .limit(limit);
}

export async function createTherapistInvite(row: Parameters<IStorage["createTherapistInvite"]>[0]) {
  return phase4Db.dbCreateTherapistInvite(requireDatabase(), row);
}

export async function getTherapistInviteByTokenHash(tokenHash: string) {
  return phase4Db.dbGetTherapistInviteByTokenHash(requireDatabase(), tokenHash);
}

export async function getTherapistInviteById(id: number) {
  return phase4Db.dbGetTherapistInviteById(requireDatabase(), id);
}

export async function listTherapistInvites(caregiverId: number, childId?: number) {
  return phase4Db.dbListTherapistInvites(requireDatabase(), caregiverId, childId);
}

export async function acceptTherapistInvite(row: Parameters<IStorage["acceptTherapistInvite"]>[0]) {
  return phase4Db.dbAcceptTherapistInvite(requireDatabase(), row);
}

export async function updateTherapistInvite(id: number, updates: Partial<TherapistInvite>) {
  return phase4Db.dbUpdateTherapistInvite(requireDatabase(), id, updates);
}

export async function createTherapistChildLink(row: Parameters<IStorage["createTherapistChildLink"]>[0]) {
  return phase4Db.dbCreateTherapistChildLink(requireDatabase(), row);
}

export async function getTherapistChildLink(therapistId: number, childId: number) {
  return phase4Db.dbGetTherapistChildLink(requireDatabase(), therapistId, childId);
}

export async function revokeTherapistLink(linkId: number, revokedBy: number) {
  return phase4Db.dbRevokeTherapistLink(requireDatabase(), linkId, revokedBy);
}

export async function listTherapistChildLinksForTherapist(therapistId: number) {
  return phase4Db.dbListTherapistChildLinks(requireDatabase(), therapistId);
}

export async function getLinkedTherapistsForChild(childId: number) {
  return phase4Db.dbGetLinkedTherapistsForChild(requireDatabase(), childId);
}

export async function getActiveChildIdsForCrisisSweep(days: number) {
  return phase4Db.dbGetActiveChildIdsForCrisisSweep(requireDatabase(), days);
}

export async function listCrisisSignalSnapshots(childId: number, limit: number) {
  return phase4Db.dbListCrisisSignalSnapshots(requireDatabase(), childId, limit);
}

export async function insertCrisisSignalSnapshot(snapshot: InsertCrisisSignalSnapshot) {
  return phase4Db.dbInsertCrisisSignalSnapshot(requireDatabase(), snapshot);
}

export async function insertCrisisEvent(event: InsertCrisisEvent) {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    const [row] = await tx
      .insert(crisisEvents)
      .values({
        childId: event.childId,
        triggerType: event.triggerType,
        severity: event.severity,
        status: "open",
        triggerPayload: event.triggerPayload,
      })
      .returning();
    const { insert } = buildCrisisFiredOutbox(row);
    await tx.insert(outboxEvents).values(insert);
    return row;
  });
}

export async function getOpenCrisisEvent(childId: number, triggerType: CrisisTriggerType) {
  return phase4Db.dbGetOpenCrisisEvent(requireDatabase(), childId, triggerType);
}

export async function getCrisisEvent(id: number) {
  return phase4Db.dbGetCrisisEvent(requireDatabase(), id);
}

export async function listUnacknowledgedCrisisEvents(firedBefore: Date) {
  return phase4Db.dbListUnacknowledgedCrisisEvents(requireDatabase(), firedBefore);
}

export async function claimCrisisReminder(id: number, at: Date) {
  return phase4Db.dbClaimCrisisReminder(requireDatabase(), id, at);
}

export async function listCrisisEventsForChild(childId: number) {
  return phase4Db.dbListCrisisEventsForChild(requireDatabase(), childId);
}

export async function updateCrisisEventStatus(id: number, fields: Parameters<IStorage["updateCrisisEventStatus"]>[1]) {
  return phase4Db.dbUpdateCrisisEventStatus(requireDatabase(), id, fields);
}

export async function insertCrisisAlertDelivery(row: Parameters<IStorage["insertCrisisAlertDelivery"]>[0]) {
  return phase4Db.dbInsertCrisisAlertDelivery(requireDatabase(), row);
}

export async function claimCrisisEmailRetry(crisisEventId: number, recipientId: number, attemptCount: number, at: Date) {
  return phase4Db.dbClaimCrisisEmailRetry(requireDatabase(), crisisEventId, recipientId, attemptCount, at);
}

export async function updateCrisisAlertDelivery(
  crisisEventId: number,
  recipientId: number,
  channel: "in_app" | "email",
  status: "pending" | "delivered" | "failed" | "failed_permanent",
  failureReason?: string,
  attemptCount?: number,
  lastAttemptAt?: Date | null,
) {
  return phase4Db.dbUpdateCrisisAlertDelivery(
    requireDatabase(),
    crisisEventId,
    recipientId,
    channel,
    status,
    failureReason,
    attemptCount,
    lastAttemptAt,
  );
}

export async function deleteBehaviorDataForChild(childId: number) {
  const db = requireDatabase();
  await db.delete(interventionCompletions).where(eq(interventionCompletions.childId, childId));
  await db.delete(outcomeSnapshots).where(eq(outcomeSnapshots.childId, childId));
  await db.delete(carePlanItems).where(eq(carePlanItems.childId, childId));
  await db.delete(behaviorEvents).where(eq(behaviorEvents.childId, childId));
  await db.delete(tabletEvents).where(eq(tabletEvents.childId, childId));
}

export async function listFailedCrisisEmailDeliveries() {
  return phase4Db.dbListFailedCrisisEmailDeliveries(requireDatabase());
}

export async function listCrisisAlertDeliveriesForRecipient(crisisEventId: number, recipientId: number) {
  return phase4Db.dbListCrisisAlertDeliveriesForRecipient(requireDatabase(), crisisEventId, recipientId);
}

export async function getCrisisSuppressionRules(childId: number) {
  return phase4Db.dbGetCrisisSuppressionRules(requireDatabase(), childId);
}

export async function upsertCrisisSuppressionRule(row: Parameters<IStorage["upsertCrisisSuppressionRule"]>[0]) {
  return phase4Db.dbUpsertCrisisSuppressionRule(requireDatabase(), row);
}

