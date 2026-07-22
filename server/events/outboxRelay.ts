import type Redis from "ioredis";
import { auxelEventSchema } from "@shared/events/schemas";
import { publishEvent } from "@shared/events/publish";
import type { IStorage } from "../storage";
import { getOutboxRelayRedis, quitOutboxRelayRedis } from "./redisClient";

export type OutboxRelayHandle = {
  stop: () => Promise<void>;
};

export type StartOutboxRelayOpts = {
  intervalMs?: number;
  maxAttempts?: number;
  batchSize?: number;
  shutdownMs?: number;
  redis?: Redis | null;
};

function envInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Polls unpublished outbox rows and XADDs them to the Redis events stream.
 * Without REDIS_URL (and no injected redis), returns a no-op stop handle.
 */
export function startOutboxRelay(storage: IStorage, opts?: StartOutboxRelayOpts): OutboxRelayHandle {
  const intervalMs = opts?.intervalMs ?? envInt("OUTBOX_RELAY_INTERVAL_MS", 2000);
  const maxAttempts = opts?.maxAttempts ?? envInt("OUTBOX_MAX_ATTEMPTS", 100);
  const batchSize = opts?.batchSize ?? envInt("OUTBOX_RELAY_BATCH_SIZE", 50);
  const shutdownMs = opts?.shutdownMs ?? envInt("OUTBOX_RELAY_SHUTDOWN_MS", 10000);

  const redis = opts?.redis !== undefined ? opts.redis : getOutboxRelayRedis();
  if (!redis) {
    console.log("outbox relay disabled (no REDIS_URL)");
    return { stop: async () => undefined };
  }
