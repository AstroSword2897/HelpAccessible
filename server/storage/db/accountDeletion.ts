/**
 * Account deletion in Postgres (S3-3; docs/backlog/S3-3-account-deletion.md §2).
 * The table list lives in server/accountDeletion/childDataTables.ts and is checked against
 * information_schema by a system test.
 */
import { asc, eq, gte, sql, type SQL } from "drizzle-orm";
import { accountDeletions, childProfiles, pendingObjectDeletions, pendingVoiceDeletions } from "@shared/schema";
import { requireDatabase } from "../helpers";
import { withAuthShadow } from "./authDualWrite";
import { CHILD_ID_TABLES, type KeyedTable } from "../../accountDeletion/childDataTables";
import type {
  AccountDeletionOptions,
  AccountDeletionPlan,
  AccountDeletionReason,
  AccountDeletionRecord,
  PendingObjectDeletion,
  PendingVoiceDeletion,
  VoiceEmbeddingItem,
} from "../types";

function intList(ids: readonly number[]): SQL {
  return sql.join(ids.map((id) => sql`${id}`), sql`, `);
}

type Executor = { execute: (query: SQL) => Promise<unknown> };

async function tableExists(tx: Executor, t: KeyedTable): Promise<boolean> {
  const result = await tx.execute(sql`SELECT to_regclass(${`${t.schema}.${t.table}`}) IS NOT NULL AS present`);
  const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as { present: boolean }[];
  return rows[0]?.present === true;
}

/** What must be removed outside the database first: the children, and mail blobs the user's mail holds. */
export async function getAccountDeletionPlan(userId: number): Promise<AccountDeletionPlan> {
  const database = requireDatabase();
  const children = await database
    .select({ id: childProfiles.id })
    .from(childProfiles)
    .where(eq(childProfiles.userId, userId));
  const blobs = await database.execute(sql`
    SELECT DISTINCT k AS key FROM (
      SELECT m.raw_blob_key AS k FROM mail_messages m
        WHERE m.mailbox_id IN (SELECT id FROM mailboxes WHERE user_id = ${userId})
           OR m.connection_id IN (SELECT id FROM mail_provider_connections WHERE user_id = ${userId})
      UNION ALL
      SELECT m.normalized_blob_key FROM mail_messages m
        WHERE m.mailbox_id IN (SELECT id FROM mailboxes WHERE user_id = ${userId})
           OR m.connection_id IN (SELECT id FROM mail_provider_connections WHERE user_id = ${userId})
      UNION ALL
      SELECT a.blob_key FROM mail_attachments a
        JOIN mail_messages m ON m.id = a.message_id
        WHERE m.mailbox_id IN (SELECT id FROM mailboxes WHERE user_id = ${userId})
           OR m.connection_id IN (SELECT id FROM mail_provider_connections WHERE user_id = ${userId})
    ) t WHERE k IS NOT NULL
  `);
  const rows = (Array.isArray(blobs) ? blobs : (blobs as { rows?: unknown[] }).rows ?? []) as { key: string }[];
  return { childIds: children.map((c) => c.id), blobKeys: rows.map((r) => r.key) };
}

/**
 * Deletes the account and everything keyed to it, and records `objectKeys` as pending deletion,
 * atomically: the objects are only ever deleted for an account whose rows are gone. Safe to repeat.
 */
export async function deleteAccountData(
  userId: number,
  objectKeys: readonly string[],
  opts: AccountDeletionOptions = {},
): Promise<void> {
  const reason: AccountDeletionReason = opts.reason ?? "user_request";
  await requireDatabase().transaction(async (tx) => {
    await recordPendingDeletions(tx, objectKeys, opts.voiceItems ?? []);
    const kids = await tx.select({ id: childProfiles.id }).from(childProfiles).where(eq(childProfiles.userId, userId));
    const childIds = kids.map((c) => c.id).sort((a, b) => a - b);
    await writeTombstone(tx, userId, childIds, reason);
    await deleteChildRows(tx, childIds);
    await deleteTherapistRows(tx, userId, childIds);
    await deleteUserRows(tx, userId);
  });
}

type Tx = Parameters<Parameters<ReturnType<typeof requireDatabase>["transaction"]>[0]>[0];

/** Objects and voice embeddings outside the database, recorded in the same transaction as the rows go. */
async function recordPendingDeletions(
  tx: Tx,
  objectKeys: readonly string[],
  voiceItemsIn: readonly VoiceEmbeddingItem[],
): Promise<void> {
  if (objectKeys.length > 0) {
    await tx
      .insert(pendingObjectDeletions)
      .values([...new Set(objectKeys)].map((objectKey) => ({ objectKey })))
      .onConflictDoNothing({ target: pendingObjectDeletions.objectKey });
  }
  const voiceItems = uniqueVoiceItems(voiceItemsIn);
  if (voiceItems.length > 0) {
    await tx.insert(pendingVoiceDeletions).values(voiceItems).onConflictDoNothing();
  }
}

/**
 * S3-4: the tombstone, written before the users row goes so it exists only for a real account.
 * A re-delete of a restored account keeps the first record. A record older than this account itself
 * is stale (left by a restore re-apply for an id this account now holds) and is replaced, so a later
 * restore cannot skip this account as "created after its deletion".
 */
async function writeTombstone(tx: Tx, userId: number, childIds: readonly number[], reason: AccountDeletionReason): Promise<void> {
  const childArray = childIds.length > 0 ? sql`ARRAY[${intList(childIds)}]::integer[]` : sql`'{}'::integer[]`;
  await tx.execute(sql`
    INSERT INTO account_deletions (account_id, child_ids, reason)
    SELECT ${userId}, ${childArray}, ${reason}
    WHERE EXISTS (SELECT 1 FROM users WHERE id = ${userId})
    ON CONFLICT (account_id) DO UPDATE
      SET child_ids = EXCLUDED.child_ids, deleted_at = NOW(), reason = EXCLUDED.reason
      WHERE account_deletions.deleted_at < (SELECT created_at FROM users WHERE id = ${userId})
  `);
}

/** Every row keyed to one of the children (childDataTables.ts), plus outbox copies and access-log rows. */
async function deleteChildRows(tx: Tx, childIds: readonly number[]): Promise<void> {
  if (childIds.length === 0) return;
  const ids = intList(childIds);
  await tx.execute(
    sql`DELETE FROM crisis_alert_deliveries WHERE crisis_event_id IN (SELECT id FROM crisis_events WHERE child_id IN (${ids}))`,
  );
  // F-24: a suppression rule names the crisis event it came from (no ON DELETE action), so it goes first.
  await tx.execute(sql`DELETE FROM crisis_suppression_rules WHERE child_id IN (${ids})`);
  for (const t of CHILD_ID_TABLES) {
    // aac exists only where migration 052 ran; a database without it holds no aac copies (S3-4).
    if (t.schema === "aac" && !(await tableExists(tx, t))) continue;
    await tx.execute(sql`DELETE FROM ${sql.identifier(t.schema)}.${sql.identifier(t.table)} WHERE child_id IN (${ids})`);
  }
  // Outbox payloads carry the child's ABC text; the envelope names the child.
  await tx.execute(
    sql`DELETE FROM outbox_events WHERE payload->>'childId' IN (${sql.join(childIds.map((id) => sql`${String(id)}`), sql`, `)})`,
  );
  await tx.execute(sql`DELETE FROM therapist_access_log WHERE child_id IN (${ids})`);
  await tx.execute(sql`DELETE FROM therapist_reviews WHERE child_id IN (${ids})`);
}

/** Access-log rows naming the user as therapist, and links and invites for the children or the user. */
async function deleteTherapistRows(tx: Tx, userId: number, childIds: readonly number[]): Promise<void> {
  // Owner decision 2026-10-16: no access-log row survives the therapist it names.
  await tx.execute(sql`DELETE FROM therapist_access_log WHERE therapist_id = ${userId}`);
  // Package 5: likewise no review survives the therapist who wrote it.
  await tx.execute(sql`DELETE FROM therapist_reviews WHERE therapist_id = ${userId}`);

  // Therapist links and invites: for the user's children, as caregiver, or as the therapist.
  const linkScope = childIds.length > 0 ? sql`child_id IN (${intList(childIds)}) OR ` : sql``;
  await tx.execute(sql`DELETE FROM therapist_child_links WHERE ${linkScope}caregiver_id = ${userId} OR therapist_id = ${userId}`);
  await tx.execute(sql`DELETE FROM therapist_invites WHERE ${linkScope}caregiver_id = ${userId} OR therapist_id = ${userId}`);
  await withAuthShadow("therapist_child_links", "delete", async () => {
    await tx.execute(sql`DELETE FROM auth.therapist_child_links WHERE ${linkScope}caregiver_id = ${userId} OR therapist_id = ${userId}`);
  });
  await withAuthShadow("therapist_invites", "delete", async () => {
    await tx.execute(sql`DELETE FROM auth.therapist_invites WHERE ${linkScope}caregiver_id = ${userId} OR therapist_id = ${userId}`);
  });
}

/** References on others' rows, email and mail, sign-in state, then the children and the account itself. */
async function deleteUserRows(tx: Tx, userId: number): Promise<void> {
  // Rows this user touched on someone else's child keep their place but lose the reference.
  await tx.execute(sql`UPDATE lap_theme_pref_audit SET actor_user_id = NULL WHERE actor_user_id = ${userId}`);
  await tx.execute(sql`UPDATE lap_theme_preference SET updated_by_user_id = NULL WHERE updated_by_user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM crisis_alert_deliveries WHERE recipient_id = ${userId}`);

  // Email: deliveries and their events, then mail connections, mailboxes and messages.
  await tx.execute(
    sql`DELETE FROM email_delivery_events WHERE delivery_id IN (SELECT id FROM email_deliveries WHERE user_id = ${userId})`,
  );
  await tx.execute(sql`DELETE FROM email_deliveries WHERE user_id = ${userId}`);
  await tx.execute(
    sql`DELETE FROM mail_messages WHERE connection_id IN (SELECT id FROM mail_provider_connections WHERE user_id = ${userId})`,
  );
  await tx.execute(sql`DELETE FROM mailboxes WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM mail_provider_connections WHERE user_id = ${userId}`);

  // Sign-in state, then the children, then the account.
  await tx.execute(sql`DELETE FROM sessions WHERE user_id = ${userId}`);
  await withAuthShadow("sessions", "delete", async () => {
    await tx.execute(sql`DELETE FROM auth.sessions WHERE user_id = ${userId}`);
  });
  await tx.execute(sql`DELETE FROM password_reset_tokens WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM password_reset_otps WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM parental_controls WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM child_mode_locks WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM synthetic_accounts WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM child_profiles WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM users WHERE id = ${userId}`);
  await withAuthShadow("users", "delete", async () => {
    await tx.execute(sql`DELETE FROM auth.users WHERE id = ${userId}`);
  });
}

function uniqueVoiceItems(items: readonly VoiceEmbeddingItem[]): VoiceEmbeddingItem[] {
  const byKey = new Map(items.map((i) => [`${i.kind}:${i.itemId}`, { kind: i.kind, itemId: i.itemId }]));
  return [...byKey.values()];
}

function voiceItemMatch(items: readonly VoiceEmbeddingItem[]): SQL {
  return sql.join(
    items.map((i) => sql`(${pendingVoiceDeletions.kind} = ${i.kind} AND ${pendingVoiceDeletions.itemId} = ${i.itemId})`),
    sql` OR `,
  );
}

export async function recordPendingVoiceDeletions(items: readonly VoiceEmbeddingItem[]): Promise<void> {
  const unique = uniqueVoiceItems(items);
  if (unique.length === 0) return;
  await requireDatabase().insert(pendingVoiceDeletions).values(unique).onConflictDoNothing();
}

export async function listPendingVoiceDeletions(limit: number): Promise<PendingVoiceDeletion[]> {
  const rows = await requireDatabase()
    .select()
    .from(pendingVoiceDeletions)
    .orderBy(
      sql`${pendingVoiceDeletions.lastAttemptAt} ASC NULLS FIRST`,
      asc(pendingVoiceDeletions.requestedAt),
      asc(pendingVoiceDeletions.kind),
      asc(pendingVoiceDeletions.itemId),
    )
    .limit(limit);
  return rows.map((r) => ({ ...r, kind: r.kind as VoiceEmbeddingItem["kind"] }));
}

export async function clearPendingVoiceDeletions(items: readonly VoiceEmbeddingItem[]): Promise<void> {
  if (items.length === 0) return;
  await requireDatabase().delete(pendingVoiceDeletions).where(voiceItemMatch(items));
}

export async function recordPendingVoiceDeletionFailure(items: readonly VoiceEmbeddingItem[], error: string): Promise<void> {
  if (items.length === 0) return;
  await requireDatabase()
    .update(pendingVoiceDeletions)
    .set({ attempts: sql`${pendingVoiceDeletions.attempts} + 1`, lastError: error.slice(0, 500), lastAttemptAt: new Date() })
    .where(voiceItemMatch(items));
}

export async function oldestPendingDeletionRequests(): Promise<{ objects: Date | null; voice: Date | null }> {
  const database = requireDatabase();
  const [o] = await database.select({ at: sql<Date | null>`MIN(${pendingObjectDeletions.requestedAt})` }).from(pendingObjectDeletions);
  const [v] = await database.select({ at: sql<Date | null>`MIN(${pendingVoiceDeletions.requestedAt})` }).from(pendingVoiceDeletions);
  const asDate = (x: Date | string | null | undefined) => (x ? new Date(x) : null);
  return { objects: asDate(o?.at), voice: asDate(v?.at) };
}

export async function listAccountDeletions(opts?: { since?: Date }): Promise<AccountDeletionRecord[]> {
  const database = requireDatabase();
  const rows = await database
    .select()
    .from(accountDeletions)
    .where(opts?.since ? gte(accountDeletions.deletedAt, opts.since) : undefined)
    .orderBy(asc(accountDeletions.deletedAt), asc(accountDeletions.accountId));
  return rows.map((r) => ({ ...r, reason: r.reason as AccountDeletionReason }));
}

export async function listPendingObjectDeletions(limit: number): Promise<PendingObjectDeletion[]> {
  const database = requireDatabase();
  const rows = await database
    .select({
      objectKey: pendingObjectDeletions.objectKey,
      requestedAt: pendingObjectDeletions.requestedAt,
      attempts: pendingObjectDeletions.attempts,
      lastError: pendingObjectDeletions.lastError,
      lastAttemptAt: pendingObjectDeletions.lastAttemptAt,
    })
    .from(pendingObjectDeletions)
    // Never tried first, then tried longest ago: a record that keeps failing moves to the back.
    .orderBy(
      sql`${pendingObjectDeletions.lastAttemptAt} ASC NULLS FIRST`,
      asc(pendingObjectDeletions.requestedAt),
      asc(pendingObjectDeletions.id),
    )
    .limit(limit);
  return rows;
}

export async function clearPendingObjectDeletion(objectKey: string): Promise<void> {
  const database = requireDatabase();
  await database.delete(pendingObjectDeletions).where(eq(pendingObjectDeletions.objectKey, objectKey));
}

export async function recordPendingObjectDeletionFailure(objectKey: string, error: string): Promise<void> {
  const database = requireDatabase();
  await database
    .update(pendingObjectDeletions)
    .set({
      attempts: sql`${pendingObjectDeletions.attempts} + 1`,
      lastError: error.slice(0, 500),
      lastAttemptAt: new Date(),
    })
    .where(eq(pendingObjectDeletions.objectKey, objectKey));
}
