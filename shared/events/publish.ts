/**
 * Server-only: publish AuXel domain events to Redis Streams.
 * Do not import from the Vite client bundle.
 */
import type Redis from "ioredis";
import { eventsStreamKey } from "./keys";
import { auxelEventSchema, type AuxelEvent } from "./schemas";

/**
 * Frozen stream entry contract: ONLY field `json` (stringified full envelope).
 * Do not add parallel top-level fields on this stream key.
 */
export async function publishEvent(
  redis: Redis,
  event: AuxelEvent,
  opts?: { prefix?: string },
): Promise<string> {
  const parsed = auxelEventSchema.parse(event);
  const key = eventsStreamKey(opts?.prefix);
  const streamId = await redis.xadd(key, "*", "json", JSON.stringify(parsed));
  if (!streamId) {
    throw new Error(`XADD to ${key} returned null`);
  }
  return streamId;
}
