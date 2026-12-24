import {
  crisisAlertDeliveries,
  crisisEvents,
  crisisSignalSnapshots,
  crisisSuppressionRules,
  behaviorEvents,
  tabletEvents,
  outcomeSnapshots,
  therapistChildLinks,
  therapistInvites,
  users,
  type CrisisEvent,
  type CrisisSeverity,
  type CrisisSignalSnapshot,
  type CrisisStatus,
  type CrisisSuppressionRule,
  type CrisisTriggerType,
  type InsertCrisisEvent,
  type InsertCrisisSignalSnapshot,
  type TherapistChildLink,
  type TherapistInvite,
  type User,
} from "@shared/schema";
import {
  authTherapistChildLinks,
  authTherapistInvites,
} from "@shared/authSchema";
import { and, desc, eq, gt, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { db as DbInstance } from "./db";
import { shadowInsert, shadowUpdate } from "./storage/db/authDualWrite";
import type { CrisisAlertDeliveryInsert, CrisisDeliveryChannel, CrisisDeliveryStatus, CrisisEmailChannel } from "./storage/types";
import { inviteTokenColumnValue } from "./therapistAuth";

type Db = NonNullable<typeof DbInstance>;

export async function dbCreateTherapistInvite(
  database: Db,
  row: {
    tokenHash: string;
    caregiverId: number;
    childId: number;
    inviteeEmail: string;
    expiresAt: Date;
  },
): Promise<TherapistInvite> {
  return await database.transaction(async (tx) => {
    const [invite] = await tx
      .insert(therapistInvites)
      .values({
        token: inviteTokenColumnValue(row.tokenHash),
        tokenHash: row.tokenHash,
        caregiverId: row.caregiverId,
        childId: row.childId,
        inviteeEmail: row.inviteeEmail.toLowerCase(),
        status: "pending",
        expiresAt: row.expiresAt,
      })
      .returning();
    await shadowInsert(tx, "therapist_invites", authTherapistInvites, invite as unknown as Record<string, unknown>);
    return invite;
  });
}

export async function dbGetTherapistInviteByTokenHash(
  database: Db,
  tokenHash: string,
): Promise<TherapistInvite | undefined> {
  const [row] = await database
    .select()
    .from(therapistInvites)
    .where(eq(therapistInvites.tokenHash, tokenHash))
    .limit(1);
  return row;
}

export async function dbGetTherapistInviteById(
  database: Db,
  id: number,
): Promise<TherapistInvite | undefined> {
  const [row] = await database.select().from(therapistInvites).where(eq(therapistInvites.id, id)).limit(1);
  return row;
}

export async function dbListTherapistInvites(
  database: Db,
  caregiverId: number,
  childId?: number,
): Promise<Omit<TherapistInvite, "token" | "tokenHash">[]> {
  const clauses = [eq(therapistInvites.caregiverId, caregiverId)];
  if (childId != null) clauses.push(eq(therapistInvites.childId, childId));
  // Explicit columns: the token/tokenHash bearer credential never leaves the database here.
  return database
    .select({
      id: therapistInvites.id,
      caregiverId: therapistInvites.caregiverId,
      childId: therapistInvites.childId,
      inviteeEmail: therapistInvites.inviteeEmail,
      therapistId: therapistInvites.therapistId,
      status: therapistInvites.status,
      createdAt: therapistInvites.createdAt,
      expiresAt: therapistInvites.expiresAt,
      acceptedAt: therapistInvites.acceptedAt,
      revokedAt: therapistInvites.revokedAt,
      revokedBy: therapistInvites.revokedBy,
    })
    .from(therapistInvites)
    .where(and(...clauses))
    .orderBy(desc(therapistInvites.createdAt));
}

/** Claim (pending → accepted) and link in one transaction; null if the invite was not pending. */
export async function dbAcceptTherapistInvite(
  database: Db,
  row: { inviteId: number; therapistId: number; childId: number; caregiverId: number; linkExpiresAt: Date | null },
): Promise<TherapistChildLink | null> {
  return await database.transaction(async (tx) => {
    const updates = { status: "accepted", acceptedAt: new Date(), therapistId: row.therapistId };
    const [claimed] = await tx
      .update(therapistInvites)
      .set(updates)
      .where(and(eq(therapistInvites.id, row.inviteId), eq(therapistInvites.status, "pending")))
      .returning({ id: therapistInvites.id });
    if (!claimed) return null;
    await shadowUpdate(
      tx,
      "therapist_invites",
      authTherapistInvites,
      updates as Record<string, unknown>,
      eq(authTherapistInvites.id, row.inviteId),
    );
    return await grantTherapistLink(tx, { ...row, expiresAt: row.linkExpiresAt });
  });
}

export async function dbUpdateTherapistInvite(
  database: Db,
  id: number,
  updates: Partial<TherapistInvite>,
): Promise<TherapistInvite | undefined> {
  return await database.transaction(async (tx) => {
    const [row] = await tx.update(therapistInvites).set(updates).where(eq(therapistInvites.id, id)).returning();
    if (row) {
      await shadowUpdate(
        tx,
        "therapist_invites",
        authTherapistInvites,
        updates as Record<string, unknown>,
        eq(authTherapistInvites.id, id),
      );
    }
    return row;
  });
}

export async function dbCreateTherapistChildLink(
  database: Db,
  row: {
    therapistId: number;
    childId: number;
    caregiverId: number;
    inviteId: number;
    expiresAt?: Date | null;
  },
): Promise<TherapistChildLink> {
  return await database.transaction(async (tx) => grantTherapistLink(tx, { ...row, expiresAt: row.expiresAt ?? null }));
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * F-24 D2: one link per therapist and child. A re-invited therapist's existing link is re-activated (new invite,
 * caregiver and expiry, revocation cleared) instead of a second row being inserted: a second row let the lookup
 * return the old revoked one, so the therapist was refused or, worse, revoking the new invite missed the active row.
 */
async function grantTherapistLink(
  tx: Tx,
  row: { therapistId: number; childId: number; caregiverId: number; inviteId: number; expiresAt: Date | null },
): Promise<TherapistChildLink> {
  const grant = {
    caregiverId: row.caregiverId,
    inviteId: row.inviteId,
    status: "active",
    grantedAt: new Date(),
    revokedAt: null,
    revokedBy: null,
    expiresAt: row.expiresAt,
  };
  const [existing] = await tx
    .select({ id: therapistChildLinks.id })
    .from(therapistChildLinks)
    .where(and(eq(therapistChildLinks.therapistId, row.therapistId), eq(therapistChildLinks.childId, row.childId)))
    .orderBy(activeLinkFirst, desc(therapistChildLinks.id))
    .limit(1)
    .for("update");
  if (existing) {
    const [link] = await tx.update(therapistChildLinks).set(grant).where(eq(therapistChildLinks.id, existing.id)).returning();
    await shadowUpdate(tx, "therapist_child_links", authTherapistChildLinks, grant as Record<string, unknown>, eq(authTherapistChildLinks.id, existing.id));
    return link;
  }
  const [link] = await tx
    .insert(therapistChildLinks)
    .values({ therapistId: row.therapistId, childId: row.childId, ...grant })
    .returning();
  await shadowInsert(tx, "therapist_child_links", authTherapistChildLinks, link as unknown as Record<string, unknown>);
  return link;
}

/** An active link sorts before a revoked one, so legacy duplicate rows resolve to the link that grants access. */
const activeLinkFirst = sql`(${therapistChildLinks.status} = 'active') DESC`;

export async function dbGetTherapistChildLink(
  database: Db,
  therapistId: number,
  childId: number,
): Promise<TherapistChildLink | undefined> {
  const [row] = await database
    .select()
    .from(therapistChildLinks)
    .where(and(eq(therapistChildLinks.therapistId, therapistId), eq(therapistChildLinks.childId, childId)))
    .orderBy(activeLinkFirst, desc(therapistChildLinks.id))
    .limit(1);
  return row;
}

export async function dbRevokeTherapistLink(database: Db, linkId: number, revokedBy: number): Promise<void> {
  const updates = { status: "revoked" as const, revokedAt: new Date(), revokedBy };
  await database.transaction(async (tx) => {
    await tx
      .update(therapistChildLinks)
      .set(updates)
      .where(eq(therapistChildLinks.id, linkId));
    await shadowUpdate(
      tx,
      "therapist_child_links",
      authTherapistChildLinks,
      updates as Record<string, unknown>,
      eq(authTherapistChildLinks.id, linkId),
    );
  });
}

export async function dbListTherapistChildLinks(
  database: Db,
  therapistId: number,
): Promise<TherapistChildLink[]> {
  return database
    .select()
    .from(therapistChildLinks)
    .where(eq(therapistChildLinks.therapistId, therapistId))
    .orderBy(desc(therapistChildLinks.grantedAt));
}

export async function dbGetLinkedTherapistsForChild(database: Db, childId: number): Promise<User[]> {
  const links = await database
    .select()
    .from(therapistChildLinks)
    .where(
      and(
        eq(therapistChildLinks.childId, childId),
        eq(therapistChildLinks.status, "active"),
        // D-9: an expired link is not access, even before the therapist's next visit records the expiry.
        or(isNull(therapistChildLinks.expiresAt), gt(therapistChildLinks.expiresAt, new Date())),
      ),
    );
  if (links.length === 0) return [];
  const ids = links.map((l) => l.therapistId);
  return database.select().from(users).where(inArray(users.id, ids));
}

export async function dbGetActiveChildIdsForCrisisSweep(database: Db, days: number): Promise<number[]> {
  const since = new Date(Date.now() - days * 86_400_000);
  const [fromSnapshots, fromAbc, fromTablet] = await Promise.all([
    database
      .selectDistinct({ childId: outcomeSnapshots.childId })
      .from(outcomeSnapshots)
      .where(gte(outcomeSnapshots.snapshotAt, since)),
    database
      .selectDistinct({ childId: behaviorEvents.childId })
      .from(behaviorEvents)
      .where(gte(behaviorEvents.occurredAt, since)),
    database
      .selectDistinct({ childId: tabletEvents.childId })
      .from(tabletEvents)
      .where(gte(tabletEvents.occurredAt, since)),
  ]);
  const ids = new Set<number>();
  for (const row of [...fromSnapshots, ...fromAbc, ...fromTablet]) ids.add(row.childId);
  return Array.from(ids);
}

export async function dbListCrisisSignalSnapshots(
  database: Db,
  childId: number,
  limit: number,
): Promise<CrisisSignalSnapshot[]> {
  return database
    .select()
    .from(crisisSignalSnapshots)
    .where(eq(crisisSignalSnapshots.childId, childId))
    .orderBy(desc(crisisSignalSnapshots.capturedAt))
    .limit(limit);
}

export async function dbInsertCrisisSignalSnapshot(
  database: Db,
  snapshot: InsertCrisisSignalSnapshot,
): Promise<CrisisSignalSnapshot> {
  const [row] = await database
    .insert(crisisSignalSnapshots)
    .values({
      childId: snapshot.childId,
      source: snapshot.source,
      windowDays: snapshot.windowDays,
      patternIds: snapshot.patternIds,
      actionPatternIds: snapshot.actionPatternIds,
      recommendationIds: snapshot.recommendationIds,
      abcEventCount: snapshot.abcEventCount,
      tabletSummary: snapshot.tabletSummary,
    })
    .returning();
  return row;
}

export async function dbInsertCrisisEvent(database: Db, event: InsertCrisisEvent): Promise<CrisisEvent> {
  const [row] = await database
    .insert(crisisEvents)
    .values({
      childId: event.childId,
      triggerType: event.triggerType,
      severity: event.severity,
      status: "open",
      triggerPayload: event.triggerPayload,
    })
    .returning();
  return row;
}

export async function dbGetOpenCrisisEvent(
  database: Db,
  childId: number,
  triggerType: CrisisTriggerType,
): Promise<CrisisEvent | undefined> {
  const [row] = await database
    .select()
    .from(crisisEvents)
    .where(
      and(
        eq(crisisEvents.childId, childId),
        eq(crisisEvents.triggerType, triggerType),
        inArray(crisisEvents.status, ["open", "acknowledged", "escalated"]),
      ),
    )
    .limit(1);
  return row;
}

/** 2.5: alerts nobody has acknowledged yet, fired at or before `firedBefore` (the reminder job's candidates). */
export async function dbListUnacknowledgedCrisisEvents(database: Db, firedBefore: Date): Promise<CrisisEvent[]> {
  return database
    .select()
    .from(crisisEvents)
    .where(and(eq(crisisEvents.status, "open"), lte(crisisEvents.firedAt, firedBefore)))
    .orderBy(crisisEvents.firedAt);
}

/**
 * 2.5: claims the one reminder for an alert. Atomic: true only for the caller that set `reminderSentAt` while the
 * alert was still unacknowledged, so a reminder is sent at most once, even across instances, and an
 * acknowledgement in between is never overwritten.
 */
export async function dbClaimCrisisReminder(database: Db, id: number, at: Date): Promise<boolean> {
  const rows = await database
    .update(crisisEvents)
    .set({ triggerPayload: sql`${crisisEvents.triggerPayload} || jsonb_build_object('reminderSentAt', ${at.toISOString()}::text)` })
    .where(
      and(
        eq(crisisEvents.id, id),
        eq(crisisEvents.status, "open"),
        sql`NOT (${crisisEvents.triggerPayload} ? 'reminderSentAt')`,
      ),
    )
    .returning({ id: crisisEvents.id });
  return rows.length > 0;
}

export async function dbGetCrisisEvent(database: Db, id: number): Promise<CrisisEvent | undefined> {
  const [row] = await database.select().from(crisisEvents).where(eq(crisisEvents.id, id)).limit(1);
  return row;
}

export async function dbListCrisisEventsForChild(
  database: Db,
  childId: number,
): Promise<CrisisEvent[]> {
  return database
    .select()
    .from(crisisEvents)
    .where(eq(crisisEvents.childId, childId))
    .orderBy(desc(crisisEvents.firedAt));
}

export async function dbUpdateCrisisEventStatus(
  database: Db,
  id: number,
  fields: {
    status: CrisisStatus;
    acknowledgedAt?: Date | null;
    acknowledgedBy?: number | null;
    escalatedAt?: Date | null;
    escalatedBy?: number | null;
    resolvedAt?: Date | null;
    resolvedBy?: number | null;
    resolutionNote?: string | null;
    triggerPayload?: Record<string, unknown>;
  },
): Promise<CrisisEvent> {
  const [row] = await database.update(crisisEvents).set(fields).where(eq(crisisEvents.id, id)).returning();
  return row;
}

function crisisDeliveryValues(row: CrisisAlertDeliveryInsert) {
  return {
    crisisEventId: row.crisisEventId,
    recipientId: row.recipientId,
    channel: row.channel,
    status: row.status,
    deliveredAt: row.deliveredAt ?? null,
    failureReason: row.failureReason ?? null,
    attemptCount: row.attemptCount ?? 0,
    lastAttemptAt: row.lastAttemptAt ?? null,
  };
}

export async function dbInsertCrisisAlertDelivery(database: Db, row: CrisisAlertDeliveryInsert): Promise<void> {
  await database.insert(crisisAlertDeliveries).values(crisisDeliveryValues(row));
}

/**
 * D-19: one statement against the unique index from migration 094, so of two racing callers exactly one gets the
 * row back (and only that one sends the email).
 */
export async function dbInsertCrisisAlertDeliveryIfMissing(database: Db, row: CrisisAlertDeliveryInsert): Promise<boolean> {
  const created = await database
    .insert(crisisAlertDeliveries)
    .values(crisisDeliveryValues(row))
    .onConflictDoNothing({
      target: [crisisAlertDeliveries.crisisEventId, crisisAlertDeliveries.recipientId, crisisAlertDeliveries.channel],
    })
    .returning({ id: crisisAlertDeliveries.id });
  return created.length > 0;
}

/** READY-1 §2: one conditional update; only the caller that gets the row back may send. */
export async function dbClaimCrisisEmailRetry(
  database: Db,
  crisisEventId: number,
  recipientId: number,
  attemptCount: number,
  at: Date,
  channel: CrisisEmailChannel = "email",
): Promise<boolean> {
  const rows = await database
    .update(crisisAlertDeliveries)
    .set({ attemptCount: attemptCount + 1, lastAttemptAt: at })
    .where(
      and(
        eq(crisisAlertDeliveries.crisisEventId, crisisEventId),
        eq(crisisAlertDeliveries.recipientId, recipientId),
        eq(crisisAlertDeliveries.channel, channel),
        eq(crisisAlertDeliveries.status, "failed"),
        eq(crisisAlertDeliveries.attemptCount, attemptCount),
      ),
    )
    .returning({ id: crisisAlertDeliveries.id });
  return rows.length > 0;
}

export async function dbUpdateCrisisAlertDelivery(
  database: Db,
  crisisEventId: number,
  recipientId: number,
  channel: CrisisDeliveryChannel,
  status: CrisisDeliveryStatus,
  failureReason?: string,
  attemptCount?: number,
  lastAttemptAt?: Date | null,
): Promise<void> {
  await database
    .update(crisisAlertDeliveries)
    .set({
      status,
      failureReason: failureReason ?? null,
      deliveredAt: status === "delivered" ? new Date() : null,
      ...(attemptCount != null ? { attemptCount } : {}),
      ...(lastAttemptAt !== undefined ? { lastAttemptAt } : {}),
    })
    .where(
      and(
        eq(crisisAlertDeliveries.crisisEventId, crisisEventId),
        eq(crisisAlertDeliveries.recipientId, recipientId),
        eq(crisisAlertDeliveries.channel, channel),
      ),
    );
}

export async function dbListCrisisAlertDeliveriesForRecipient(
  database: Db,
  crisisEventId: number,
  recipientId: number,
): Promise<
  Array<{
    channel: CrisisDeliveryChannel;
    status: CrisisDeliveryStatus;
  }>
> {
  const rows = await database
    .select({
      channel: crisisAlertDeliveries.channel,
      status: crisisAlertDeliveries.status,
    })
    .from(crisisAlertDeliveries)
    .where(
      and(
        eq(crisisAlertDeliveries.crisisEventId, crisisEventId),
        eq(crisisAlertDeliveries.recipientId, recipientId),
      ),
    );
  return rows as Array<{
    channel: CrisisDeliveryChannel;
    status: CrisisDeliveryStatus;
  }>;
}

export async function dbListFailedCrisisEmailDeliveries(database: Db): Promise<
  Array<{
    crisisEventId: number;
    recipientId: number;
    channel: string;
    status: string;
    failureReason: string | null;
    attemptCount: number;
    lastAttemptAt: Date | null;
    createdAt: Date;
  }>
> {
  return database
    .select({
      crisisEventId: crisisAlertDeliveries.crisisEventId,
      recipientId: crisisAlertDeliveries.recipientId,
      channel: crisisAlertDeliveries.channel,
      status: crisisAlertDeliveries.status,
      failureReason: crisisAlertDeliveries.failureReason,
      attemptCount: crisisAlertDeliveries.attemptCount,
      lastAttemptAt: crisisAlertDeliveries.lastAttemptAt,
      createdAt: crisisAlertDeliveries.createdAt,
    })
    .from(crisisAlertDeliveries)
    // D-19: reminders are retried exactly like the first email.
    .where(
      and(
        inArray(crisisAlertDeliveries.channel, ["email", "email_reminder"]),
        eq(crisisAlertDeliveries.status, "failed"),
      ),
    );
}

export async function dbGetCrisisSuppressionRules(
  database: Db,
  childId: number,
): Promise<CrisisSuppressionRule[]> {
  return database.select().from(crisisSuppressionRules).where(eq(crisisSuppressionRules.childId, childId));
}

export async function dbUpsertCrisisSuppressionRule(
  database: Db,
  row: {
    childId: number;
    triggerType: CrisisTriggerType;
    suppressedUntil: Date;
    createdByEvent?: number;
  },
): Promise<void> {
  const existing = await database
    .select()
    .from(crisisSuppressionRules)
    .where(
      and(
        eq(crisisSuppressionRules.childId, row.childId),
        eq(crisisSuppressionRules.triggerType, row.triggerType),
      ),
    )
    .limit(1);

  if (existing[0]) {
    await database
      .update(crisisSuppressionRules)
      .set({
        suppressedUntil: row.suppressedUntil,
        createdByEvent: row.createdByEvent ?? null,
      })
      .where(eq(crisisSuppressionRules.id, existing[0].id));
    return;
  }

  await database.insert(crisisSuppressionRules).values({
    childId: row.childId,
    triggerType: row.triggerType,
    suppressedUntil: row.suppressedUntil,
    createdByEvent: row.createdByEvent ?? null,
  });
}
