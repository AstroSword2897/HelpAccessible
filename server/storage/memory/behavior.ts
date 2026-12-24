import type {
  CarePlanItem,
  InsertCarePlanItem,
  InterventionCompletion,
  InsertOutcomeSnapshot,
  OutcomeSnapshot,
  TabletEvent,
  InsertTabletEvent,
  BehaviorEvent,
  InsertBehaviorEvent,
  InsertCrisisEvent,
  InsertCrisisSignalSnapshot,
  CrisisEvent,
  CrisisSignalSnapshot,
  CrisisTriggerType,
  TherapistInvite,
  TherapistChildLink,
  User,
  LearnerProfileRow,
  InsertLearnerProfile,
  SkillTargetRow,
  SkillSessionLogRow,
  InsertInterventionCompletion,
} from "@shared/schema";
import { EMPTY_RECOMMENDATION_LINEAGE } from "@shared/behavior/feedbackContract";
import { normalizeTagsForStorage } from "@shared/behavior/normalize";
import type { CarePlanPatchItem } from "@shared/behavior/carePlanPatch";
import {
  buildBehaviorCreatedOutbox,
  buildCommunicationTapOutbox,
  buildCrisisFiredOutbox,
} from "../../events/outboxEnvelopes";
import type { CrisisDeliveryChannel, CrisisDeliveryStatus, CrisisEmailChannel, IStorage } from "../types";
import type { MemoryStorage } from "../MemoryStorage";
import type { BehaviorEventListOptions } from "../types";
import { DuplicateApplyIdempotencyError } from "../duplicateApply";
import { getBehaviorPipelineMaxEvents } from "../../behaviorSafetyFlags";
import { recordBehaviorAbcCreated, recordBehaviorInterventionCompleted } from "../../observability/metrics";
import { inviteTokenColumnValue } from "../../therapistAuth";

/** Match DatabaseStorage: ORDER BY occurred_at DESC, id DESC */
function occurredAtMs(value: unknown): number {
  const ms = new Date(String(value ?? "")).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function sortByOccurredAtDescIdDesc<T extends { occurredAt: unknown; id: number }>(
  rows: readonly T[],
): T[] {
  return [...rows].sort((a, b) => {
    const byTime = occurredAtMs(b.occurredAt) - occurredAtMs(a.occurredAt);
    if (byTime !== 0) return byTime;
    return b.id - a.id;
  });
}

function listLimit(options?: BehaviorEventListOptions): number {
  const max = options?.forPipeline ? getBehaviorPipelineMaxEvents() : 200;
  const fallback = options?.forPipeline ? Math.min(200, max) : 50;
  return Math.max(1, Math.min(max, options?.limit ?? fallback));
}

export function bumpMemoryBehaviorDataRevision(store: MemoryStorage, childId: number): void {
  const child = store.childProfiles.get(childId);
  if (!child) return;
  child.behaviorDataRevision = (child.behaviorDataRevision ?? 0) + 1;
}

function inWindow(occurredAt: unknown, since?: Date, until?: Date): boolean {
  const ms = occurredAtMs(occurredAt);
  if (since && ms < since.getTime()) return false;
  if (until && ms > until.getTime()) return false;
  return true;
}

function afterCursor(
  row: { occurredAt: unknown; id: number },
  cursorOccurredAt?: Date,
  cursorId?: number,
): boolean {
  if (cursorOccurredAt == null || cursorId == null) return true;
  const ms = occurredAtMs(row.occurredAt);
  const cursorMs = cursorOccurredAt.getTime();
  return ms < cursorMs || (ms === cursorMs && row.id < cursorId);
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

// Domain: behavior (MemoryStorage)
export async function listCarePlanItems(store: MemoryStorage, childId: number): Promise<CarePlanItem[]> {
  return store.carePlanItems
    .filter((i) => i.childId === childId)
    .sort((a, b) => {
      const byReview =
        new Date(a.reviewDate as Date).getTime() - new Date(b.reviewDate as Date).getTime();
      return byReview !== 0 ? byReview : a.id - b.id;
    });
}

export async function replaceCarePlanItems(
  store: MemoryStorage,
  childId: number,
  items: InsertCarePlanItem[],
  audit?: { actorUserId: number },
): Promise<CarePlanItem[]> {
  const snapshot = {
    items: [...store.carePlanItems],
    audit: [...store.carePlanReplaceAuditList],
    reports: store.caregiverOutcomeReportsList,
    nextItemId: store.nextCarePlanItemId,
    nextAuditId: store.nextCarePlanReplaceAuditId,
    revision: store.childProfiles.get(childId)?.behaviorDataRevision,
  };
  try {
    const prior = store.carePlanItems.filter((i) => i.childId === childId);
    const priorIds = new Set(prior.map((i) => i.id));
    // D1: before the items go, each report keeps the item it was about (matches Postgres).
    store.caregiverOutcomeReportsList = store.caregiverOutcomeReportsList.map((r) =>
      r.childId === childId && r.carePlanItemId != null && priorIds.has(r.carePlanItemId)
        ? { ...r, previousPlanItemId: r.carePlanItemId, carePlanItemId: null }
        : r,
    );
    store.carePlanItems = store.carePlanItems.filter((i) => i.childId !== childId);

    const now = new Date();
    const inserted: CarePlanItem[] = items.map((item) => ({
      id: store.nextCarePlanItemId++,
      childId,
      goalText: item.goalText,
      reviewDate: item.reviewDate as any,
      notes: item.notes ?? null,
      status: item.status ?? "active",
      interventionId: (item as CarePlanItem).interventionId ?? null,
      sourcePatternId: (item as CarePlanItem).sourcePatternId ?? null,
      sourceRuleId: (item as CarePlanItem).sourceRuleId ?? null,
      rulesetVersion: (item as CarePlanItem).rulesetVersion ?? null,
      appliedAt: null,
      source: item.source ?? "manual",
      createdAt: now,
      updatedAt: now,
    }));

    store.carePlanItems.push(...inserted);
    if (audit) {
      if (!Number.isInteger(audit.actorUserId) || audit.actorUserId < 1) {
        throw new Error("care_plan_replace_audit_actor_required");
      }
      const recordId = store.nextCarePlanReplaceAuditId++;
      store.carePlanReplaceAuditList.push({
        id: recordId,
        childId,
        actorUserId: audit.actorUserId,
        replacedAt: now,
        priorItemCount: prior.length,
        newItemCount: inserted.length,
        priorItemsJson: carePlanAuditSnapshot(prior),
        newItemsJson: carePlanAuditSnapshot(inserted),
      });
      // D1: the reports stamped above name this replace.
      store.caregiverOutcomeReportsList = store.caregiverOutcomeReportsList.map((r) =>
        r.childId === childId && r.previousPlanReplaceId == null && r.previousPlanItemId != null && priorIds.has(r.previousPlanItemId)
          ? { ...r, previousPlanReplaceId: recordId }
          : r,
      );
    }
    bumpMemoryBehaviorDataRevision(store, childId);
    return inserted;
  } catch (err) {
    store.carePlanItems = snapshot.items;
    store.carePlanReplaceAuditList = snapshot.audit;
    store.caregiverOutcomeReportsList = snapshot.reports;
    store.nextCarePlanItemId = snapshot.nextItemId;
    store.nextCarePlanReplaceAuditId = snapshot.nextAuditId;
    const child = store.childProfiles.get(childId);
    if (child && snapshot.revision != null) child.behaviorDataRevision = snapshot.revision;
    throw err;
  }
}

export async function appendCarePlanItems(store: MemoryStorage, childId: number, items: CarePlanPatchItem[]): Promise<CarePlanItem[]> {
  if (items.length === 0) return [];
  const now = new Date();
  const inserted: CarePlanItem[] = items.map((item) => ({
    id: store.nextCarePlanItemId++,
    childId,
    goalText: item.goalText,
    reviewDate: item.reviewDate as any,
    notes: null,
    status: item.status,
    interventionId: item.interventionId,
    sourcePatternId: item.sourcePatternId,
    sourceRuleId: item.sourceRuleId,
    rulesetVersion: null,
    appliedAt: now,
    source: item.source,
    createdAt: now,
    updatedAt: now,
  }));
  store.carePlanItems.push(...inserted);
  return inserted;
}

export async function applyCarePlanWithOutcomeSnapshot(store: MemoryStorage, 
  childId: number,
  items: CarePlanPatchItem[],
  snapshot: InsertOutcomeSnapshot,
  options?: { idempotencyKey?: string },
): Promise<CarePlanItem[]> {
  if (options?.idempotencyKey) {
    const key = `${childId}:${options.idempotencyKey}`;
    if (store.applyIdempotencyKeys.has(key)) {
      throw new DuplicateApplyIdempotencyError(options.idempotencyKey);
    }
    store.applyIdempotencyKeys.set(key, new Date());
  }
  const appended = await store.appendCarePlanItems(childId, items);
  // Plan 2.2: the items applied with this snapshot carry its rule-set version, as in Postgres.
  const rulesetVersion = snapshot.rulesetVersion ?? null;
  const inserted = appended.map((i) => ({ ...i, rulesetVersion }));
  const stamped = new Map(inserted.map((i) => [i.id, i]));
  store.carePlanItems = store.carePlanItems.map((i) => stamped.get(i.id) ?? i);
  try {
    await store.insertOutcomeSnapshot(childId, snapshot);
    bumpMemoryBehaviorDataRevision(store, childId);
    return inserted;
  } catch (err) {
    const insertedIds = new Set(inserted.map((i) => i.id));
    store.carePlanItems = store.carePlanItems.filter((i) => !insertedIds.has(i.id));
    if (options?.idempotencyKey) {
      store.applyIdempotencyKeys.delete(`${childId}:${options.idempotencyKey}`);
    }
    throw err;
  }
}

export async function recordInterventionCompletion(store: MemoryStorage, 
  childId: number,
  completion: Omit<InsertInterventionCompletion, "childId">,
): Promise<InterventionCompletion> {
  const completedAt = completion.completedAt ?? new Date();
  const dup = store.interventionCompletionsList.find(
    (r) =>
      r.childId === childId &&
      r.interventionId === completion.interventionId &&
      new Date(r.completedAt as any).getTime() === completedAt.getTime(),
  );
  if (dup) return dup;

  const row: InterventionCompletion = {
    id: store.nextInterventionCompletionId++,
    childId,
    interventionId: completion.interventionId,
    completedAt,
    source: completion.source ?? "manual",
    carePlanItemId: completion.carePlanItemId ?? null,
    notes: completion.notes ?? null,
    createdAt: new Date(),
  };
  store.interventionCompletionsList.push(row);
  bumpMemoryBehaviorDataRevision(store, childId);
  recordBehaviorInterventionCompleted();
  return row;
}

/** READY-1 §1: see IStorage. Synchronous between the check and the push, so it is atomic in one process. */
export async function recordInterventionCompletionOnce(
  store: MemoryStorage,
  childId: number,
  completion: Omit<InsertInterventionCompletion, "childId">,
  restMs: number,
): Promise<{ completion: InterventionCompletion; duplicate: boolean }> {
  const at = (completion.completedAt ?? new Date()).getTime();
  const recent = store.interventionCompletionsList
    .filter(
      (r) =>
        r.childId === childId &&
        r.interventionId === completion.interventionId &&
        Math.abs(new Date(r.completedAt as Date).getTime() - at) <= restMs,
    )
    .sort((a, b) => new Date(b.completedAt as Date).getTime() - new Date(a.completedAt as Date).getTime())[0];
  if (recent) return { completion: recent, duplicate: true };
  const row = await recordInterventionCompletion(store, childId, { ...completion, completedAt: new Date(at) });
  return { completion: row, duplicate: false };
}

export async function getLastCompletionsByChild(store: MemoryStorage, childId: number): Promise<Record<string, Date>> {
  const result: Record<string, Date> = {};
  for (const r of store.interventionCompletionsList) {
    if (r.childId !== childId) continue;
    const d = new Date(r.completedAt as any);
    const prev = result[r.interventionId];
    if (!prev || d > prev) result[r.interventionId] = d;
  }
  return result;
}

export async function getCompletionsSince(store: MemoryStorage, childId: number, since: Date): Promise<InterventionCompletion[]> {
  return store.interventionCompletionsList.filter(
    (r) => r.childId === childId && new Date(r.completedAt as any) >= since,
  );
}

export async function insertOutcomeSnapshot(store: MemoryStorage, childId: number, snapshot: InsertOutcomeSnapshot): Promise<void> {
  store.outcomeSnapshotsList.push({
    id: store.nextOutcomeSnapshotId++,
    childId,
    snapshotAt: new Date(),
    windowDays: snapshot.windowDays,
    patternIds: snapshot.patternIds,
    severityCounts: snapshot.severityCounts,
    abcEventCount: snapshot.abcEventCount,
    recommendationIds: snapshot.recommendationIds,
    recommendationLineage: snapshot.recommendationLineage ?? EMPTY_RECOMMENDATION_LINEAGE,
    adherence7d: snapshot.adherence7d ?? null,
    rulesetVersion: snapshot.rulesetVersion ?? null,
    createdAt: new Date(),
  });
}

export async function listOutcomeSnapshots(store: MemoryStorage, childId: number, limit = 50): Promise<OutcomeSnapshot[]> {
  const safeLimit = Math.max(1, Math.min(200, limit));
  return store.outcomeSnapshotsList
    .filter((s) => s.childId === childId)
    .sort((a, b) => {
      const byTime = b.snapshotAt.getTime() - a.snapshotAt.getTime();
      return byTime !== 0 ? byTime : b.id - a.id;
    })
    .slice(0, safeLimit)
    .map((s) => ({
      id: s.id,
      childId: s.childId,
      snapshotAt: s.snapshotAt,
      windowDays: s.windowDays,
      patternIds: s.patternIds,
      severityCounts: s.severityCounts,
      abcEventCount: s.abcEventCount,
      recommendationIds: s.recommendationIds,
      recommendationLineage: s.recommendationLineage,
      adherence7d: s.adherence7d,
      rulesetVersion: s.rulesetVersion,
      createdAt: s.createdAt,
    }));
}

export async function ingestTabletEvents(store: MemoryStorage, childId: number, events: InsertTabletEvent[]): Promise<{ accepted: number; deduped: number }> {
  let accepted = 0;
  let deduped = 0;
  for (const e of events) {
    if (store.tabletEvents.some((row) => row.clientEventId === e.clientEventId)) {
      deduped += 1;
      continue;
    }
    const snapshot = {
      tablet: [...store.tabletEvents],
      outbox: [...store.outboxEventsList],
      nextTablet: store.nextTabletEventId,
      nextOutbox: store.nextOutboxEventId,
    };
    try {
      const row: TabletEvent = {
        id: store.nextTabletEventId++,
        childId,
        clientEventId: e.clientEventId,
        eventType: e.eventType as any,
        payload: e.payload as any,
        occurredAt: e.occurredAt as any,
        receivedAt: new Date(),
      };
      store.tabletEvents.unshift(row);
      if (row.eventType === "communication_tap") {
        const { insert } = buildCommunicationTapOutbox(row);
        store.outboxEventsList.push(store.toOutboxRow(insert));
      }
      accepted += 1;
    } catch (err) {
      store.tabletEvents = snapshot.tablet;
      store.outboxEventsList = snapshot.outbox;
      store.nextTabletEventId = snapshot.nextTablet;
      store.nextOutboxEventId = snapshot.nextOutbox;
      throw err;
    }
  }
  if (accepted > 0) bumpMemoryBehaviorDataRevision(store, childId);
  return { accepted, deduped };
}

export async function listTabletEvents(store: MemoryStorage, 
  childId: number,
  options?: BehaviorEventListOptions & { eventType?: TabletEvent["eventType"] },
): Promise<TabletEvent[]> {
  const limit = listLimit(options);
  const offset = options?.cursorOccurredAt ? 0 : Math.max(0, options?.offset ?? 0);
  const eventType = options?.eventType ?? null;
  const list = sortByOccurredAtDescIdDesc(
    store.tabletEvents.filter(
      (row) =>
        row.childId === childId &&
        (!eventType || row.eventType === eventType) &&
        inWindow(row.occurredAt, options?.since, options?.until) &&
        afterCursor(row, options?.cursorOccurredAt, options?.cursorId),
    ),
  );
  return list.slice(offset, offset + limit);
}

export async function createBehaviorEvent(store: MemoryStorage, event: InsertBehaviorEvent): Promise<BehaviorEvent> {
  const snapshot = {
    behavior: [...store.behaviorEvents],
    outbox: [...store.outboxEventsList],
    nextBehavior: store.nextBehaviorEventId,
    nextOutbox: store.nextOutboxEventId,
  };
  try {
    const row: BehaviorEvent = {
      id: store.nextBehaviorEventId++,
      childId: event.childId,
      antecedent: event.antecedent,
      behavior: event.behavior,
      consequence: event.consequence,
      severity: (event.severity as any) ?? "medium",
      contextTags: normalizeTagsForStorage((event.contextTags as string[]) ?? []),
      notes: (event.notes as any) ?? null,
      durationMs: (event as any).durationMs ?? null,
      endedAt: (event as any).endedAt ?? null,
      settingFamiliarity: (event as any).settingFamiliarity ?? "known",
      personFamiliarity: (event as any).personFamiliarity ?? "known",
      analysisPeriod: (event as any).analysisPeriod ?? "intervention",
      occurredAt: event.occurredAt as any,
      createdAt: new Date(),
    };
    store.behaviorEvents.unshift(row);
    const { insert } = buildBehaviorCreatedOutbox(row);
    store.outboxEventsList.push(store.toOutboxRow(insert));
    bumpMemoryBehaviorDataRevision(store, event.childId);
    recordBehaviorAbcCreated(row.severity);
    return row;
  } catch (err) {
    store.behaviorEvents = snapshot.behavior;
    store.outboxEventsList = snapshot.outbox;
    store.nextBehaviorEventId = snapshot.nextBehavior;
    store.nextOutboxEventId = snapshot.nextOutbox;
    throw err;
  }
}

export async function listBehaviorEvents(store: MemoryStorage, 
  childId: number,
  options?: BehaviorEventListOptions & { severity?: BehaviorEvent["severity"] },
): Promise<BehaviorEvent[]> {
  const limit = listLimit(options);
  const offset = options?.cursorOccurredAt ? 0 : Math.max(0, options?.offset ?? 0);
  const severity = options?.severity ?? null;
  const list = sortByOccurredAtDescIdDesc(
    store.behaviorEvents.filter(
      (row) =>
        row.childId === childId &&
        (!severity || row.severity === severity) &&
        inWindow(row.occurredAt, options?.since, options?.until) &&
        afterCursor(row, options?.cursorOccurredAt, options?.cursorId),
    ),
  );
  return list.slice(offset, offset + limit);
}

export async function countBehaviorEventsInWindow(
  store: MemoryStorage,
  childId: number,
  since: Date,
  until: Date,
): Promise<number> {
  return store.behaviorEvents.filter(
    (row) => row.childId === childId && inWindow(row.occurredAt, since, until),
  ).length;
}

export async function countTabletEventsInWindow(
  store: MemoryStorage,
  childId: number,
  since: Date,
  until: Date,
): Promise<number> {
  return store.tabletEvents.filter(
    (row) => row.childId === childId && inWindow(row.occurredAt, since, until),
  ).length;
}

export async function cleanupExpiredApplyIdempotency(
  store: MemoryStorage,
  olderThan: Date,
): Promise<number> {
  let removed = 0;
  for (const [key, at] of store.applyIdempotencyKeys.entries()) {
    if (at < olderThan) {
      store.applyIdempotencyKeys.delete(key);
      removed += 1;
    }
  }
  return removed;
}

export async function getLearnerProfile(store: MemoryStorage, childId: number): Promise<LearnerProfileRow | undefined> {
  return store.learnerProfilesMap.get(childId);
}

export async function upsertLearnerProfile(store: MemoryStorage, 
  childId: number,
  profile: Omit<InsertLearnerProfile, "childId">,
): Promise<LearnerProfileRow> {
  const row: LearnerProfileRow = {
    childId,
    reinforcerCategories: profile.reinforcerCategories ?? [],
    regulationStrategies: profile.regulationStrategies ?? [],
    knownDifficultyContexts: profile.knownDifficultyContexts ?? [],
    availableSettings: profile.availableSettings ?? [],
    highAversionTriggers: profile.highAversionTriggers ?? [],
    updatedAt: new Date(),
  };
  store.learnerProfilesMap.set(childId, row);
  bumpMemoryBehaviorDataRevision(store, childId);
  return row;
}

export async function listSkillTargets(store: MemoryStorage, childId: number): Promise<SkillTargetRow[]> {
  return store.skillTargetsList
    .filter((t) => t.childId === childId && !t.archivedAt)
    .sort((a, b) => a.id - b.id);
}

export async function listSkillSessionLogs(store: MemoryStorage, childId: number, options?: { limit?: number }): Promise<SkillSessionLogRow[]> {
  const limit = Math.max(1, Math.min(200, options?.limit ?? 200));
  return store.skillSessionLogsList.filter((s) => s.childId === childId).slice(0, limit);
}

export async function createTherapistInvite(store: MemoryStorage, row: Parameters<IStorage["createTherapistInvite"]>[0]): Promise<TherapistInvite> {
  const invite: TherapistInvite = {
    id: store.nextTherapistInviteId++,
    token: inviteTokenColumnValue(row.tokenHash),
    tokenHash: row.tokenHash,
    caregiverId: row.caregiverId,
    childId: row.childId,
    inviteeEmail: row.inviteeEmail.toLowerCase(),
    therapistId: null,
    status: "pending",
    createdAt: new Date(),
    expiresAt: row.expiresAt,
    acceptedAt: null,
    revokedAt: null,
    revokedBy: null,
  };
  store.therapistInvitesList.push(invite);
  return invite;
}

export async function getTherapistInviteByTokenHash(store: MemoryStorage, tokenHash: string) {
  return store.therapistInvitesList.find((i) => i.tokenHash === tokenHash);
}

export async function getTherapistInviteById(store: MemoryStorage, id: number) {
  return store.therapistInvitesList.find((i) => i.id === id);
}

export async function listTherapistInvites(store: MemoryStorage, caregiverId: number, childId?: number) {
  return store.therapistInvitesList
    .filter((i) => i.caregiverId === caregiverId && (childId == null || i.childId === childId))
    .sort((a, b) => new Date(b.createdAt as Date).getTime() - new Date(a.createdAt as Date).getTime())
    .map(({ token: _token, tokenHash: _tokenHash, ...summary }) => summary);
}

/** Synchronous check-and-set: no await between the pending check and the claim, so no race. */
export async function acceptTherapistInvite(
  store: MemoryStorage,
  row: Parameters<IStorage["acceptTherapistInvite"]>[0],
): Promise<TherapistChildLink | null> {
  const idx = store.therapistInvitesList.findIndex((i) => i.id === row.inviteId);
  if (idx < 0 || store.therapistInvitesList[idx].status !== "pending") return null;
  store.therapistInvitesList[idx] = {
    ...store.therapistInvitesList[idx],
    status: "accepted",
    acceptedAt: new Date(),
    therapistId: row.therapistId,
  };
  return createTherapistChildLink(store, {
    therapistId: row.therapistId,
    childId: row.childId,
    caregiverId: row.caregiverId,
    inviteId: row.inviteId,
    expiresAt: row.linkExpiresAt,
  });
}

export async function updateTherapistInvite(store: MemoryStorage, id: number, updates: Partial<TherapistInvite>) {
  const idx = store.therapistInvitesList.findIndex((i) => i.id === id);
  if (idx < 0) return undefined;
  store.therapistInvitesList[idx] = { ...store.therapistInvitesList[idx], ...updates };
  return store.therapistInvitesList[idx];
}

export async function createTherapistChildLink(store: MemoryStorage, row: Parameters<IStorage["createTherapistChildLink"]>[0]) {
  // F-24 D2: one link per therapist and child; a re-invite re-activates it (as Postgres does).
  const existing = await getTherapistChildLink(store, row.therapistId, row.childId);
  if (existing) {
    Object.assign(existing, {
      caregiverId: row.caregiverId,
      inviteId: row.inviteId,
      status: "active",
      grantedAt: new Date(),
      revokedAt: null,
      revokedBy: null,
      expiresAt: row.expiresAt ?? null,
    });
    return existing;
  }
  const link: TherapistChildLink = {
    id: store.nextTherapistChildLinkId++,
    therapistId: row.therapistId,
    childId: row.childId,
    caregiverId: row.caregiverId,
    inviteId: row.inviteId,
    status: "active",
    grantedAt: new Date(),
    revokedAt: null,
    revokedBy: null,
    expiresAt: row.expiresAt ?? null,
  };
  store.therapistChildLinksList.push(link);
  return link;
}

export async function getTherapistChildLink(store: MemoryStorage, therapistId: number, childId: number) {
  // Active first, then newest: legacy duplicate rows resolve to the link that grants access (as Postgres does).
  const pair = store.therapistChildLinksList.filter((l) => l.therapistId === therapistId && l.childId === childId);
  return pair.sort((a, b) => Number(b.status === "active") - Number(a.status === "active") || b.id - a.id)[0];
}

export async function revokeTherapistLink(store: MemoryStorage, linkId: number, revokedBy: number) {
  const link = store.therapistChildLinksList.find((l) => l.id === linkId);
  if (link) {
    link.status = "revoked";
    link.revokedAt = new Date();
    link.revokedBy = revokedBy;
  }
}

export async function listTherapistChildLinksForTherapist(store: MemoryStorage, therapistId: number) {
  return store.therapistChildLinksList.filter((l) => l.therapistId === therapistId);
}

export async function getLinkedTherapistsForChild(store: MemoryStorage, childId: number) {
  // D-9: an expired link is not access (expiry is otherwise only recorded when the therapist next opens the child).
  const now = Date.now();
  const links = store.therapistChildLinksList.filter(
    (l) =>
      l.childId === childId &&
      l.status === "active" &&
      (l.expiresAt == null || new Date(l.expiresAt as Date).getTime() > now),
  );
  return links
    .map((l) => store.users.get(l.therapistId))
    .filter((u): u is User => u != null);
}

export async function getActiveChildIdsForCrisisSweep(store: MemoryStorage, days: number) {
  const since = Date.now() - days * 86_400_000;
  const ids = new Set<number>();
  for (const s of store.outcomeSnapshotsList) {
    if (new Date(s.snapshotAt).getTime() >= since) ids.add(s.childId);
  }
  for (const e of store.behaviorEvents) {
    if (new Date(e.occurredAt as Date).getTime() >= since) ids.add(e.childId);
  }
  for (const e of store.tabletEvents) {
    if (new Date(e.occurredAt as Date).getTime() >= since) ids.add(e.childId);
  }
  return Array.from(ids);
}

export async function listCrisisSignalSnapshots(store: MemoryStorage, childId: number, limit: number): Promise<CrisisSignalSnapshot[]> {
  return store.crisisSignalSnapshotsList
    .filter((s) => s.childId === childId)
    .sort((a, b) => new Date(b.capturedAt as Date).getTime() - new Date(a.capturedAt as Date).getTime())
    .slice(0, limit);
}

export async function insertCrisisSignalSnapshot(store: MemoryStorage, snapshot: InsertCrisisSignalSnapshot): Promise<CrisisSignalSnapshot> {
  const row: CrisisSignalSnapshot = {
    id: store.nextCrisisSignalSnapshotId++,
    childId: snapshot.childId,
    capturedAt: new Date(),
    source: snapshot.source,
    windowDays: snapshot.windowDays,
    patternIds: snapshot.patternIds,
    actionPatternIds: snapshot.actionPatternIds,
    recommendationIds: snapshot.recommendationIds,
    abcEventCount: snapshot.abcEventCount,
    tabletSummary: snapshot.tabletSummary,
  };
  store.crisisSignalSnapshotsList.push(row);
  return row;
}

/** Mirrors idx_ce_one_open_per_trigger (migrations/018): one open or acknowledged event per child and trigger. */
const CRISIS_UNIQUE_OPEN_STATUSES = new Set(["open", "acknowledged"]);

export async function insertCrisisEvent(store: MemoryStorage, event: InsertCrisisEvent): Promise<CrisisEvent> {
  const clash = store.crisisEventsList.some(
    (e) => e.childId === event.childId && e.triggerType === event.triggerType && CRISIS_UNIQUE_OPEN_STATUSES.has(e.status),
  );
  if (clash) {
    throw Object.assign(new Error('duplicate key value violates unique constraint "idx_ce_one_open_per_trigger"'), {
      code: "23505",
    });
  }
  const snapshot = {
    crisis: [...store.crisisEventsList],
    outbox: [...store.outboxEventsList],
    nextCrisis: store.nextCrisisEventId,
    nextOutbox: store.nextOutboxEventId,
  };
  try {
    const row: CrisisEvent = {
      id: store.nextCrisisEventId++,
      childId: event.childId,
      triggerType: event.triggerType,
      severity: event.severity,
      status: "open",
      triggerPayload: event.triggerPayload,
      firedAt: new Date(),
      acknowledgedAt: null,
      acknowledgedBy: null,
      escalatedAt: null,
      escalatedBy: null,
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
    };
    store.crisisEventsList.push(row);
    const { insert } = buildCrisisFiredOutbox(row);
    store.outboxEventsList.push(store.toOutboxRow(insert));
    return row;
  } catch (err) {
    store.crisisEventsList = snapshot.crisis;
    store.outboxEventsList = snapshot.outbox;
    store.nextCrisisEventId = snapshot.nextCrisis;
    store.nextOutboxEventId = snapshot.nextOutbox;
    throw err;
  }
}

export async function getOpenCrisisEvent(store: MemoryStorage, childId: number, triggerType: CrisisTriggerType) {
  return store.crisisEventsList.find(
    (e) =>
      e.childId === childId &&
      e.triggerType === triggerType &&
      (e.status === "open" || e.status === "acknowledged" || e.status === "escalated"),
  );
}

export async function getCrisisEvent(store: MemoryStorage, id: number) {
  return store.crisisEventsList.find((e) => e.id === id);
}

export async function listUnacknowledgedCrisisEvents(store: MemoryStorage, firedBefore: Date) {
  return store.crisisEventsList
    .filter((e) => e.status === "open" && new Date(e.firedAt as Date).getTime() <= firedBefore.getTime())
    .sort((a, b) => new Date(a.firedAt as Date).getTime() - new Date(b.firedAt as Date).getTime());
}

export async function claimCrisisReminder(store: MemoryStorage, id: number, at: Date) {
  const idx = store.crisisEventsList.findIndex((e) => e.id === id);
  if (idx < 0) return false;
  const event = store.crisisEventsList[idx];
  const payload = (event.triggerPayload ?? {}) as Record<string, unknown>;
  if (event.status !== "open" || "reminderSentAt" in payload) return false;
  store.crisisEventsList[idx] = { ...event, triggerPayload: { ...payload, reminderSentAt: at.toISOString() } };
  return true;
}

export async function listCrisisEventsForChild(store: MemoryStorage, childId: number) {
  return store.crisisEventsList
    .filter((e) => e.childId === childId)
    .sort((a, b) => new Date(b.firedAt as Date).getTime() - new Date(a.firedAt as Date).getTime());
}

export async function updateCrisisEventStatus(store: MemoryStorage, id: number, fields: Parameters<IStorage["updateCrisisEventStatus"]>[1]) {
  const idx = store.crisisEventsList.findIndex((e) => e.id === id);
  if (idx < 0) throw new Error("Crisis event not found");
  store.crisisEventsList[idx] = {
    ...store.crisisEventsList[idx],
    ...fields,
    triggerPayload: fields.triggerPayload ?? store.crisisEventsList[idx].triggerPayload,
  };
  return store.crisisEventsList[idx];
}

export async function insertCrisisAlertDelivery(store: MemoryStorage, row: Parameters<IStorage["insertCrisisAlertDelivery"]>[0]) {
  store.crisisAlertDeliveriesList.push({
    id: store.nextCrisisAlertDeliveryId++,
    crisisEventId: row.crisisEventId,
    recipientId: row.recipientId,
    channel: row.channel,
    status: row.status,
    deliveredAt: row.deliveredAt ?? null,
    failureReason: row.failureReason ?? null,
    attemptCount: row.attemptCount ?? 0,
    lastAttemptAt: row.lastAttemptAt ?? null,
    createdAt: new Date(),
  });
}

/** D-19: see IStorage. Synchronous check and push (no await between them), so one caller creates the row. */
export async function insertCrisisAlertDeliveryIfMissing(
  store: MemoryStorage,
  row: Parameters<IStorage["insertCrisisAlertDeliveryIfMissing"]>[0],
): Promise<boolean> {
  const exists = store.crisisAlertDeliveriesList.some(
    (d) => d.crisisEventId === row.crisisEventId && d.recipientId === row.recipientId && d.channel === row.channel,
  );
  if (exists) return false;
  store.crisisAlertDeliveriesList.push({
    id: store.nextCrisisAlertDeliveryId++,
    crisisEventId: row.crisisEventId,
    recipientId: row.recipientId,
    channel: row.channel,
    status: row.status,
    deliveredAt: row.deliveredAt ?? null,
    failureReason: row.failureReason ?? null,
    attemptCount: row.attemptCount ?? 0,
    lastAttemptAt: row.lastAttemptAt ?? null,
    createdAt: new Date(),
  });
  return true;
}

/** READY-1 §2: see IStorage. Synchronous check and update, so one caller wins in a process. */
export async function claimCrisisEmailRetry(
  store: MemoryStorage,
  crisisEventId: number,
  recipientId: number,
  attemptCount: number,
  at: Date,
  channel: CrisisEmailChannel = "email",
): Promise<boolean> {
  const row = store.crisisAlertDeliveriesList.find(
    (d) => d.crisisEventId === crisisEventId && d.recipientId === recipientId && d.channel === channel,
  );
  if (!row || row.status !== "failed" || row.attemptCount !== attemptCount) return false;
  row.attemptCount = attemptCount + 1;
  row.lastAttemptAt = at;
  return true;
}

export async function updateCrisisAlertDelivery(store: MemoryStorage, 
  crisisEventId: number,
  recipientId: number,
  channel: CrisisDeliveryChannel,
  status: CrisisDeliveryStatus,
  failureReason?: string,
  attemptCount?: number,
  lastAttemptAt?: Date | null,
) {
  const row = store.crisisAlertDeliveriesList.find(
    (d) =>
      d.crisisEventId === crisisEventId &&
      d.recipientId === recipientId &&
      d.channel === channel,
  );
  if (row) {
    row.status = status;
    row.failureReason = failureReason ?? null;
    row.deliveredAt = status === "delivered" ? new Date() : row.deliveredAt;
    if (attemptCount != null) row.attemptCount = attemptCount;
    if (lastAttemptAt !== undefined) row.lastAttemptAt = lastAttemptAt;
  }
}

export async function deleteBehaviorDataForChild(store: MemoryStorage, childId: number): Promise<void> {
  store.behaviorEvents = store.behaviorEvents.filter((e) => e.childId !== childId);
  store.carePlanItems = store.carePlanItems.filter((e) => e.childId !== childId);
  store.outcomeSnapshotsList = store.outcomeSnapshotsList.filter((e) => e.childId !== childId);
  store.interventionCompletionsList = store.interventionCompletionsList.filter((e) => e.childId !== childId);
  store.tabletEvents = store.tabletEvents.filter((e) => e.childId !== childId);
}

export async function listFailedCrisisEmailDeliveries(store: MemoryStorage) {
  // D-19: reminders are retried exactly like the first email.
  return store.crisisAlertDeliveriesList.filter(
    (d) => (d.channel === "email" || d.channel === "email_reminder") && d.status === "failed",
  );
}

export async function listCrisisAlertDeliveriesForRecipient(store: MemoryStorage, crisisEventId: number, recipientId: number) {
  return store.crisisAlertDeliveriesList
    .filter((d) => d.crisisEventId === crisisEventId && d.recipientId === recipientId)
    .map((d) => ({
      channel: d.channel as CrisisDeliveryChannel,
      status: d.status as CrisisDeliveryStatus,
    }));
}

export async function getCrisisSuppressionRules(store: MemoryStorage, childId: number) {
  return store.crisisSuppressionRulesList.filter((r) => r.childId === childId);
}

export async function upsertCrisisSuppressionRule(store: MemoryStorage, row: Parameters<IStorage["upsertCrisisSuppressionRule"]>[0]) {
  const existing = store.crisisSuppressionRulesList.find(
    (r) => r.childId === row.childId && r.triggerType === row.triggerType,
  );
  if (existing) {
    existing.suppressedUntil = row.suppressedUntil;
    existing.createdByEvent = row.createdByEvent ?? null;
    return;
  }
  store.crisisSuppressionRulesList.push({
    id: store.nextCrisisSuppressionRuleId++,
    childId: row.childId,
    triggerType: row.triggerType,
    suppressedUntil: row.suppressedUntil,
    createdByEvent: row.createdByEvent ?? null,
    createdAt: new Date(),
  });
}

