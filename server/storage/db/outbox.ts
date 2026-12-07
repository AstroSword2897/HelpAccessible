import {
  type OutboxEvent,
  type InsertOutboxEvent,
  outboxEvents,
} from "@shared/schema";
import { and, asc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { requireDatabase, outboxClaimEligibleWhere } from "../helpers";
import { recordOutboxInsertDuration } from "../../observability/metrics";
// Domain: outbox (DatabaseStorage)
export async function insertOutboxEvent(row: InsertOutboxEvent): Promise<OutboxEvent> {
  const started = Date.now();
  try {
    const database = requireDatabase();
    const [created] = await database.insert(outboxEvents).values(row).returning();
    return created;
  } finally {
    recordOutboxInsertDuration(Date.now() - started);
  }
}

export async function claimUnpublishedOutboxEvents(opts: {
  limit: number;
  maxAttempts: number;
}): Promise<OutboxEvent[]> {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    const selected = await tx
      .select()
      .from(outboxEvents)
      .where(outboxClaimEligibleWhere(opts.maxAttempts))
      .orderBy(asc(outboxEvents.id))
      .limit(opts.limit)
      .for("update", { skipLocked: true });

    const now = new Date();
    const claimed: OutboxEvent[] = [];
    for (const row of selected) {
      const [updated] = await tx
        .update(outboxEvents)
        .set({ claimedAt: now })
        .where(eq(outboxEvents.id, row.id))
        .returning();
      claimed.push(updated ?? { ...row, claimedAt: now });
    }
    return claimed;
  });
}

export async function markOutboxPublished(ids: number[], publishedAt: Date): Promise<void> {
  if (ids.length === 0) return;
  const database = requireDatabase();
  await database
    .update(outboxEvents)
    .set({ publishedAt, claimedAt: null })
    .where(sql`${outboxEvents.id} IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
}

export async function recordOutboxPublishFailure(id: number, error: string): Promise<void> {
  const database = requireDatabase();
  await database
    .update(outboxEvents)
    .set({
      attemptCount: sql`${outboxEvents.attemptCount} + 1`,
      lastError: error.slice(0, 2000),
      claimedAt: null,
    })
    .where(eq(outboxEvents.id, id));
}

export async function processUnpublishedOutboxBatch(
  opts: { limit: number; maxAttempts: number },
  handler: (row: OutboxEvent) => Promise<"published" | "failed">,
): Promise<{ published: number; failed: number }> {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(outboxEvents)
      .where(outboxClaimEligibleWhere(opts.maxAttempts))
      .orderBy(asc(outboxEvents.id))
      .limit(opts.limit)
      .for("update", { skipLocked: true });

    let published = 0;
    let failed = 0;
    const now = new Date();

    for (const row of rows) {
      let result: "published" | "failed";
      try {
        result = await handler(row);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await tx
          .update(outboxEvents)
          .set({
            attemptCount: sql`${outboxEvents.attemptCount} + 1`,
            lastError: message.slice(0, 2000),
            claimedAt: null,
          })
          .where(eq(outboxEvents.id, row.id));
        failed += 1;
        continue;
      }

      if (result === "published") {
        await tx
          .update(outboxEvents)
          .set({ publishedAt: now, lastError: null, claimedAt: null })
          .where(eq(outboxEvents.id, row.id));
        published += 1;
      } else {
        await tx
          .update(outboxEvents)
          .set({
            attemptCount: sql`${outboxEvents.attemptCount} + 1`,
            lastError: "handler returned failed",
            claimedAt: null,
          })
          .where(eq(outboxEvents.id, row.id));
        failed += 1;
      }
    }

    return { published, failed };
  });
}

export async function countStuckOutboxEvents(maxAttempts: number): Promise<number> {
  const database = requireDatabase();
  const [row] = await database
    .select({ count: sql<number>`count(*)::int` })
    .from(outboxEvents)
    .where(
      and(isNull(outboxEvents.publishedAt), gte(outboxEvents.attemptCount, maxAttempts)),
    );
  return Number(row?.count ?? 0);
}

export async function countPendingOutboxEvents(maxAttempts: number): Promise<number> {
  const database = requireDatabase();
  const [row] = await database
    .select({ count: sql<number>`count(*)::int` })
    .from(outboxEvents)
    .where(
      and(isNull(outboxEvents.publishedAt), lt(outboxEvents.attemptCount, maxAttempts)),
    );
  return Number(row?.count ?? 0);
}

/**
 * created_at is not indexed: the partial index idx_outbox_events_unpublished narrows to waiting rows (normally
 * few), which are then sorted. Ordering by id would be index-only but is not guaranteed to follow created_at.
 */
export async function oldestPendingOutboxCreatedAt(maxAttempts: number): Promise<Date | null> {
  const database = requireDatabase();
  const [row] = await database
    .select({ createdAt: outboxEvents.createdAt })
    .from(outboxEvents)
    .where(and(isNull(outboxEvents.publishedAt), lt(outboxEvents.attemptCount, maxAttempts)))
    .orderBy(asc(outboxEvents.createdAt))
    .limit(1);
  return row?.createdAt ?? null;
}

