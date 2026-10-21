/**
 * Server-only: publish AuXel domain events to Redis Streams.
 * Do not import from the Vite client bundle.
 */
import type Redis from "ioredis";
import { eventsStreamKey } from "./keys";
import { auxelEventSchema, type AuxelEvent } from "./schemas";

/**
 * S3-4: the stream is capped on every write (`MAXLEN ~`, approximate so Redis trims whole nodes cheaply).
 * Entries carry a child id and Talk text, so the stream must not grow forever; the 30-day limit and
 * deleted-account cleanup run daily (server/events/streamRetention.ts). Size it from staging.
 */
export const DEFAULT_EVENTS_STREAM_MAXLEN = 1_000_000;

function streamMaxLen(explicit?: number): number {
  if (explicit !== undefined && Number.isInteger(explicit) && explicit > 0) return explicit;
  const raw = typeof process !== "undefined" ? process.env.EVENTS_STREAM_MAXLEN?.trim() : undefined;
  const fromEnv = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isInteger(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_EVENTS_STREAM_MAXLEN;
}

/**
 * Frozen stream entry contract: ONLY field `json` (stringified full envelope).
 * Do not add parallel top-level fields on this stream key.
 */
export async function publishEvent(
  redis: Redis,
  event: AuxelEvent,
  opts?: { prefix?: string; maxLen?: number },
): Promise<string> {
  const parsed = auxelEventSchema.parse(event);
  const key = eventsStreamKey(opts?.prefix);
  const maxLen = String(streamMaxLen(opts?.maxLen));
  const streamId = await redis.xadd(key, "MAXLEN", "~", maxLen, "*", "json", JSON.stringify(parsed));
  if (!streamId) {
    throw new Error(`XADD to ${key} returned null`);
  }
  return streamId;
}
