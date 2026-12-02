/**
 * Account deletion for MemoryStorage (tests and no-database mode; S3-3).
 * MemoryStorage has many collections, so this sweeps every one by what its rows say about
 * themselves (childId, userId, ...) instead of keeping a second hand-written list that could drift
 * from the real schema. A test deep-scans the store afterwards to prove nothing is left.
 */
import type {
  AccountDeletionOptions,
  AccountDeletionPlan,
  AccountDeletionReason,
  AccountDeletionRecord,
  PendingObjectDeletion,
  PendingVoiceDeletion,
  VoiceEmbeddingItem,
} from "../types";

type Row = Record<string, unknown>;
type Store = Record<string, unknown> & { childProfiles: Map<number, { id: number; userId: number }> };

const CHILD_FIELDS = ["childId", "child_id"] as const;
const USER_FIELDS = ["userId", "user_id", "caregiverId", "caregiver_id", "recipientId"] as const;
/** Collections where the user may also be the therapist on the row (links and invites). */
const THERAPIST_COLLECTIONS = new Set(["therapistChildLinksList", "therapistInvitesList", "therapistReviewsList"]);
/** Fields that reference a user on someone else's row: cleared instead of deleting the row. */
const ACTOR_FIELDS = ["actorUserId", "updatedByUserId"] as const;

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Map) && !(value instanceof Set) && !(value instanceof Date);
}

function ownedChildIds(store: Store, userId: number): Set<number> {
  return new Set([...store.childProfiles.values()].filter((c) => c.userId === userId).map((c) => c.id));
}

function belongs(row: Row, collection: string, userId: number, childIds: ReadonlySet<number>): boolean {
  for (const f of CHILD_FIELDS) if (typeof row[f] === "number" && childIds.has(row[f] as number)) return true;
  for (const f of USER_FIELDS) if (row[f] === userId) return true;
  if (THERAPIST_COLLECTIONS.has(collection) && row.therapistId === userId) return true;
  const nested = row.user;
  if (isRow(nested) && nested.id === userId) return true; // sessions carry their user
  return false;
}

export async function getAccountDeletionPlan(store: Store, userId: number): Promise<AccountDeletionPlan> {
  const mailboxIds = new Set(
    [...((store.mailboxes as Map<number, Row> | undefined)?.values() ?? [])].filter((m) => m.userId === userId).map((m) => m.id as number),
  );
  const connectionIds = new Set(
    [...((store.mailProviderConnections as Map<number, Row> | undefined)?.values() ?? [])].filter((c) => c.userId === userId).map((c) => c.id as number),
  );
  const messages = [...((store.mailMessages as Map<number, Row> | undefined)?.values() ?? [])].filter(
    (m) => mailboxIds.has(m.mailboxId as number) || connectionIds.has(m.connectionId as number),
  );
  const messageIds = new Set(messages.map((m) => m.id as number));
  const attachmentKeys = [...((store.mailAttachments as Map<number, Row> | undefined)?.values() ?? [])]
    .filter((a) => messageIds.has(a.messageId as number))
    .map((a) => a.blobKey);
  const keys = [...messages.flatMap((m) => [m.rawBlobKey, m.normalizedBlobKey]), ...attachmentKeys].filter(
    (k): k is string => typeof k === "string",
  );
  return { childIds: [...ownedChildIds(store, userId)], blobKeys: [...new Set(keys)] };
}

/** Rows first, then the pending-deletion records, so a failure part-way records nothing. */
export async function deleteAccountData(
  store: Store,
  userId: number,
  objectKeys: readonly string[],
  opts: AccountDeletionOptions = {},
): Promise<void> {
  const reason: AccountDeletionReason = opts.reason ?? "user_request";
  // S3-4: the tombstone exists only for a real account. A repeat keeps the first one, unless that one is
  // older than the account itself (stale, as in Postgres), which is replaced.
  const user = (store.users as Map<number, { createdAt?: Date | null }>).get(userId);
  const childIds = [...ownedChildIds(store, userId)].sort((a, b) => a - b);
  deleteRows(store, userId);
  const tombstones = store.accountDeletions as Map<number, AccountDeletionRecord>;
  const previous = tombstones.get(userId);
  const stale = previous && user?.createdAt && previous.deletedAt.getTime() < user.createdAt.getTime();
  if (user && (!previous || stale)) {
    tombstones.set(userId, { accountId: userId, childIds, deletedAt: new Date(), reason });
  }
  const pending = store.pendingObjectDeletions as Map<string, PendingObjectDeletion>;
  for (const objectKey of objectKeys) {
    if (!pending.has(objectKey)) pending.set(objectKey, { objectKey, requestedAt: new Date(), attempts: 0, lastError: null, lastAttemptAt: null });
  }
  recordPendingVoiceDeletions(store, opts.voiceItems ?? []);
}

const voiceKey = (i: VoiceEmbeddingItem) => `${i.kind}:${i.itemId}`;
const pendingVoice = (store: Store) => store.pendingVoiceDeletions as Map<string, PendingVoiceDeletion>;

export function recordPendingVoiceDeletions(store: Store, items: readonly VoiceEmbeddingItem[]): void {
  const pending = pendingVoice(store);
  for (const { kind, itemId } of items) {
    const key = voiceKey({ kind, itemId });
    if (!pending.has(key)) pending.set(key, { kind, itemId, requestedAt: new Date(), attempts: 0, lastError: null, lastAttemptAt: null });
  }
}

export function listPendingVoiceDeletions(store: Store, limit: number): PendingVoiceDeletion[] {
  const tried = (r: PendingVoiceDeletion) => (r.lastAttemptAt ? r.lastAttemptAt.getTime() : -Infinity);
  return [...pendingVoice(store).values()]
    .sort(
      (a, b) =>
        tried(a) - tried(b) ||
        a.requestedAt.getTime() - b.requestedAt.getTime() ||
        a.kind.localeCompare(b.kind) ||
        a.itemId.localeCompare(b.itemId),
    )
    .slice(0, limit)
    .map((r) => ({ ...r }));
}

export function clearPendingVoiceDeletions(store: Store, items: readonly VoiceEmbeddingItem[]): void {
  for (const i of items) pendingVoice(store).delete(voiceKey(i));
}

export function recordPendingVoiceDeletionFailure(store: Store, items: readonly VoiceEmbeddingItem[], error: string): void {
  const pending = pendingVoice(store);
  for (const i of items) {
    const row = pending.get(voiceKey(i));
    if (row) pending.set(voiceKey(i), { ...row, attempts: row.attempts + 1, lastError: error.slice(0, 500), lastAttemptAt: new Date() });
  }
}

export function oldestPendingDeletionRequests(store: Store): { objects: Date | null; voice: Date | null } {
  const oldest = (rows: Iterable<{ requestedAt: Date }>) =>
    [...rows].reduce<Date | null>((min, r) => (!min || r.requestedAt < min ? r.requestedAt : min), null);
  return {
    objects: oldest((store.pendingObjectDeletions as Map<string, PendingObjectDeletion>).values()),
    voice: oldest(pendingVoice(store).values()),
  };
}

export function listAccountDeletions(store: Store, opts?: { since?: Date }): AccountDeletionRecord[] {
  const since = opts?.since?.getTime() ?? -Infinity;
  return [...(store.accountDeletions as Map<number, AccountDeletionRecord>).values()]
    .filter((r) => r.deletedAt.getTime() >= since)
    .sort((a, b) => a.deletedAt.getTime() - b.deletedAt.getTime() || a.accountId - b.accountId)
    .map((r) => ({ ...r, childIds: [...r.childIds] }));
}

export function listPendingObjectDeletions(store: Store, limit: number): PendingObjectDeletion[] {
  const pending = store.pendingObjectDeletions as Map<string, PendingObjectDeletion>;
  // Never tried first, then tried longest ago, then oldest request: a record that keeps failing
  // moves to the back (as the Postgres query).
  const tried = (r: PendingObjectDeletion) => (r.lastAttemptAt ? r.lastAttemptAt.getTime() : -Infinity);
  return [...pending.values()]
    .sort((a, b) => tried(a) - tried(b) || a.requestedAt.getTime() - b.requestedAt.getTime())
    .slice(0, limit)
    .map((r) => ({ ...r }));
}

export function clearPendingObjectDeletion(store: Store, objectKey: string): void {
  (store.pendingObjectDeletions as Map<string, PendingObjectDeletion>).delete(objectKey);
}

export function recordPendingObjectDeletionFailure(store: Store, objectKey: string, error: string): void {
  const pending = store.pendingObjectDeletions as Map<string, PendingObjectDeletion>;
  const row = pending.get(objectKey);
  if (row) pending.set(objectKey, { ...row, attempts: row.attempts + 1, lastError: error.slice(0, 500), lastAttemptAt: new Date() });
}

function deleteRows(store: Store, userId: number): void {
  const childIds = ownedChildIds(store, userId);
  // Mail rows hang off mailboxes and connections, which carry the user id.
  const mailMessageIds = new Set<number>();
  const mailboxIds = new Set(
    [...((store.mailboxes as Map<number, Row> | undefined)?.values() ?? [])].filter((m) => m.userId === userId).map((m) => m.id as number),
  );
  const connectionIds = new Set(
    [...((store.mailProviderConnections as Map<number, Row> | undefined)?.values() ?? [])].filter((c) => c.userId === userId).map((c) => c.id as number),
  );
  for (const m of (store.mailMessages as Map<number, Row> | undefined)?.values() ?? []) {
    if (mailboxIds.has(m.mailboxId as number) || connectionIds.has(m.connectionId as number)) mailMessageIds.add(m.id as number);
  }
  const deliveryIds = new Set(
    [...((store.emailDeliveries as Map<number, Row> | undefined)?.values() ?? [])].filter((d) => d.userId === userId).map((d) => d.id as number),
  );
  const crisisEventIds = new Set(
    ((store.crisisEventsList as Row[] | undefined) ?? []).filter((e) => childIds.has(e.childId as number)).map((e) => e.id as number),
  );

  for (const [name, value] of Object.entries(store)) {
    if (Array.isArray(value)) {
      const kept: unknown[] = [];
      for (const item of value) {
        if (!isRow(item)) {
          kept.push(item);
          continue;
        }
        if (belongs(item, name, userId, childIds) || (name === "crisisAlertDeliveriesList" && crisisEventIds.has(item.crisisEventId as number))) continue;
        for (const f of ACTOR_FIELDS) if (item[f] === userId) item[f] = null;
        kept.push(item);
      }
      store[name] = kept;
    } else if (value instanceof Map) {
      const next = new Map<unknown, unknown>();
      for (const [key, item] of value) {
        if (name === "users" && key === userId) continue;
        if (name === "childProfiles" && childIds.has(key as number)) continue;
        if (name === "mailMessages" && mailMessageIds.has(key as number)) continue;
        if (name === "mailAttachments" && mailMessageIds.has((item as Row).messageId as number)) continue;
        if (name === "emailDeliveries" && deliveryIds.has(key as number)) continue;
        if (name === "emailDeliveryEvents") continue;
        if (name === "mailSyncCursors" && mailboxIds.has((item as Row).mailboxId as number)) continue;
        if (typeof key === "number" && childIds.has(key) && !isRow(item)) continue;
        if (isRow(item) && belongs(item, name, userId, childIds)) continue;
        next.set(key, item);
      }
      store[name] = next;
    }
  }
  // emailDeliveryEvents is an array in MemoryStorage: drop the user's deliveries' events.
  const events = store.emailDeliveryEvents;
  if (Array.isArray(events)) {
    store.emailDeliveryEvents = (events as Row[]).filter((e) => !deliveryIds.has(e.deliveryId as number));
  }
  // Outbox rows name the child inside their payload.
  const outbox = store.outboxEventsList;
  if (Array.isArray(outbox)) {
    store.outboxEventsList = (outbox as Row[]).filter((e) => {
      const payload = e.payload;
      return !(isRow(payload) && typeof payload.childId === "number" && childIds.has(payload.childId));
    });
  }
}
