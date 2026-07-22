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

  let stopping = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;
  let running = false;

  const tick = async () => {
    if (stopping || running) return;
    running = true;
    try {
      await storage.processUnpublishedOutboxBatch(
        { limit: batchSize, maxAttempts },
        async (row) => {
          const envelope = auxelEventSchema.parse(row.payload);
          if (row.eventId !== envelope.eventId) {
            throw new Error(
              `outbox eventId mismatch: row=${row.eventId} envelope=${envelope.eventId}`,
            );
          }
          await publishEvent(redis, envelope);
          return "published";
        },
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn("[outbox-relay] batch error", message);
    } finally {
      running = false;
    }
  };

  const schedule = () => {
    if (stopping) return;
    timer = setTimeout(() => {
      inFlight = tick().finally(() => {
        inFlight = null;
        schedule();
      });
    }, intervalMs);
  };

  // Kick off first tick soon without blocking startup.
  inFlight = tick().finally(() => {
    inFlight = null;
    schedule();
  });

  return {
    stop: async () => {
      stopping = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (inFlight) {
        await Promise.race([
          inFlight,
          new Promise<void>((resolve) => setTimeout(resolve, shutdownMs)),
        ]);
      }
      if (opts?.redis === undefined) {
        await quitOutboxRelayRedis();
      }
    },
  };
}
