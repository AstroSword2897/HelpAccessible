/**
 * Server-only: consume AuXel domain events from Redis Streams (consumer groups).
 * Do not import from the Vite client bundle.
 *
 * New groups use startId `$` (tip of stream) — no replay of existing entries.
 * Redis Streams are a forward bus, not a historical event store.
 */
import type Redis from "ioredis";
import { eventsStreamKey } from "./keys";
import { safeParseAuxelEvent, type AuxelEvent } from "./schemas";

export type EnsureConsumerGroupOpts = {
  group: string;
  prefix?: string;
  /** Default `$` — only new messages after group creation. */
  startId?: string;
};

export async function ensureConsumerGroup(
  redis: Redis,
  opts: EnsureConsumerGroupOpts,
): Promise<void> {
  const key = eventsStreamKey(opts.prefix);
  const startId = opts.startId ?? "$";
  try {
    await redis.xgroup("CREATE", key, opts.group, startId, "MKSTREAM");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("BUSYGROUP")) return;
    throw err;
  }
}

export type ReadGroupOpts = {
  group: string;
  consumer: string;
  count?: number;
  blockMs?: number;
  prefix?: string;
};
