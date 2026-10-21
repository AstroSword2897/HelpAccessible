import type Redis from "ioredis";
import { auxelEventSchema } from "@shared/events/schemas";
import { publishEvent } from "@shared/events/publish";
import type { IStorage } from "../storage";
import { getOutboxRelayRedis, quitOutboxRelayRedis } from "./redisClient";
import {
  recordOutboxBatch,
  recordOutboxPublishDuration,
  setOutboxQueueDepth,
  setOutboxOldestPendingCreatedAt,
  setOutboxStuckCount,
  setRedisPublisherUp,
  withSpan,
} from "../observability/metrics";
import { logger } from "../log";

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
    logger.info({ event_type: "outbox_relay" }, "outbox relay disabled (no REDIS_URL)");
    setRedisPublisherUp(false);
    return { stop: async () => undefined };
  }

  let stopping = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;
  let running = false;

  const pingPublisher = async () => {
    try {
      const pong = await redis.ping();
      setRedisPublisherUp(pong === "PONG" || pong === "pong" || Boolean(pong));
    } catch {
      setRedisPublisherUp(false);
    }
  };

  const tick = async () => {
    if (stopping || running) return;
    running = true;
    try {
      await withSpan("outbox.relay.tick", {}, async () => {
        const started = Date.now();
        await pingPublisher();

        const pollStarted = Date.now();
        const result = await storage.processUnpublishedOutboxBatch(
          { limit: batchSize, maxAttempts },
          async (row) => {
            const publishStarted = Date.now();
            try {
              const envelope = auxelEventSchema.parse(row.payload);
              if (row.eventId !== envelope.eventId) {
                throw new Error(
                  `outbox eventId mismatch: row=${row.eventId} envelope=${envelope.eventId}`,
                );
              }
              await publishEvent(redis, envelope);
              return "published";
            } finally {
              recordOutboxPublishDuration(Date.now() - publishStarted);
            }
          },
        );
        const pollDurationMs = Date.now() - pollStarted;

        recordOutboxBatch({
          published: result.published,
          failed: result.failed,
          durationMs: Date.now() - started,
          pollDurationMs,
        });
        try {
          const [stuck, pending, oldestPending] = await Promise.all([
            storage.countStuckOutboxEvents(maxAttempts),
            storage.countPendingOutboxEvents(maxAttempts),
            storage.oldestPendingOutboxCreatedAt(maxAttempts),
          ]);
          setOutboxStuckCount(stuck);
          setOutboxQueueDepth(pending);
          setOutboxOldestPendingCreatedAt(oldestPending);
        } catch (stuckErr) {
          const message = stuckErr instanceof Error ? stuckErr.message : String(stuckErr);
          logger.warn({ event_type: "outbox_relay", err: message }, "outbox depth metrics error");
        }
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn({ event_type: "outbox_relay", err: message }, "outbox relay batch error");
      setRedisPublisherUp(false);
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
      setRedisPublisherUp(false);
    },
  };
}
