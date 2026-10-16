/**
 * S3-4 §2.4: retention for the Redis events stream (docs/backlog/S3-4-deletion-gaps.md).
 *
 * Entries carry a child id and, for Talk, the spoken text. Daily:
 * 1. trim everything older than STREAM_RETENTION_DAYS (`XTRIM MINID`, exact);
 * 2. remove the remaining entries of children whose account was deleted (from the S3-4 tombstone), so a
 *    deleted account's entries last at most a day.
 * One instance at a time (a short Redis lock). Throws on a Redis or storage error; the scheduler in
 * server/index.ts logs it and tries again the next day.
 */
import { randomUUID } from "node:crypto";
import type Redis from "ioredis";
import { eventsStreamKey, redisPrefix } from "@shared/events/keys";
import type { IStorage } from "../storage/types";
import { recordDeletionStoreAck } from "../observability/deletionMetrics";

export const STREAM_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const SCAN_BATCH = 500;
/** Longer than a run takes; a crashed holder frees the lock on its own. */
const LOCK_TTL_MS = 15 * 60 * 1000;

export type StreamRetentionResult = { ran: boolean; trimmed: number; removed: number };

type StreamEntry = [id: string, fields: string[]];

function entryChildId(fields: string[]): number | null {
  const at = fields.indexOf("json");
  if (at < 0 || at + 1 >= fields.length) return null;
  try {
    const childId = (JSON.parse(fields[at + 1]) as { childId?: unknown }).childId;
    return typeof childId === "number" ? childId : null;
  } catch {
    return null;
  }
}

async function removeEntriesOf(redis: Redis, key: string, childIds: ReadonlySet<number>, batch: number): Promise<number> {
  let removed = 0;
  let start = "-";
  for (;;) {
    const page = (await redis.xrange(key, start, "+", "COUNT", batch)) as StreamEntry[];
    if (page.length === 0) break;
    const doomed = page.filter(([, fields]) => {
      const childId = entryChildId(fields);
      return childId !== null && childIds.has(childId);
    });
    if (doomed.length > 0) removed += await redis.xdel(key, ...doomed.map(([id]) => id));
    if (page.length < batch) break;
    start = `(${page[page.length - 1][0]}`;
  }
  return removed;
}

export async function runStreamRetention(
  redis: Redis,
  storage: IStorage,
  opts: { now?: Date; prefix?: string; batch?: number } = {},
): Promise<StreamRetentionResult> {
  const now = opts.now ?? new Date();
  const key = eventsStreamKey(opts.prefix);
  const lockKey = `${redisPrefix(opts.prefix)}:lock:stream-retention`;
  const token = randomUUID();
  if ((await redis.set(lockKey, token, "PX", LOCK_TTL_MS, "NX")) !== "OK") {
    return { ran: false, trimmed: 0, removed: 0 };
  }
  try {
    const cutoffMs = now.getTime() - STREAM_RETENTION_DAYS * DAY_MS;
    // Exact, not `~`: approximate trimming only drops whole stream nodes (~100 entries), so an old entry
    // sharing a node with newer ones would outlive the 30 days (seen on a real Redis).
    const trimmed = Number(await redis.xtrim(key, "MINID", `${cutoffMs}-0`));

    // A deletion older than the window has no entries left after the trim, so only recent ones matter.
    const recent = await storage.listAccountDeletions({ since: new Date(cutoffMs - DAY_MS) });
    const childIds = new Set(recent.flatMap((r) => r.childIds));
    const removed = childIds.size > 0 ? await removeEntriesOf(redis, key, childIds, opts.batch ?? SCAN_BATCH) : 0;
    recordDeletionStoreAck("redis_stream", "success", removed);
    return { ran: true, trimmed, removed };
  } catch (err) {
    recordDeletionStoreAck("redis_stream", "failure");
    throw err;
  } finally {
    // Release only our own lock (it may have expired and been taken by another instance).
    if ((await redis.get(lockKey)) === token) await redis.del(lockKey);
  }
}
