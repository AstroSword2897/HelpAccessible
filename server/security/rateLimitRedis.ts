import Redis from "ioredis";
import { logger } from "../log";

/**
 * Optional shared Redis client for cross-replica rate limits.
 * Separate from session store so limits can be tested / reset independently.
 */

let shared: Redis | null | undefined;
/** When set (including null), tests bypass env-based client creation. */
let testOverride: Redis | null | undefined;

function assertTestOnly(name: string): void {
  if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
    throw new Error(`${name} is only for automated tests`);
  }
}

export function setRateLimitRedisForTests(client: Redis | null | undefined): void {
  assertTestOnly("setRateLimitRedisForTests");
  testOverride = client;
}

export function resetRateLimitRedisForTests(): void {
  assertTestOnly("resetRateLimitRedisForTests");
  testOverride = undefined;
  if (shared) {
    void shared.quit().catch(() => undefined);
  }
  shared = undefined;
}

export function getRateLimitRedis(): Redis | null {
  if (testOverride !== undefined) return testOverride;

  // Vitest stays in-process unless a test injects Redis or opts in — avoids flaky shared counters.
  if (process.env.VITEST && process.env.RATE_LIMIT_REDIS_IN_TESTS !== "1") {
    return null;
  }

  if (shared !== undefined) return shared;

  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) {
    shared = null;
    return null;
  }

  const client = new Redis(redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
  });
  client.connect().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    logger.error({ detail: message }, "[rate-limit] Redis connection failed; using in-process limits.");
  });
  shared = client;
  return shared;
}

const REDIS_PREFIX = () => process.env.REDIS_PREFIX?.trim() || "auxel";

/** Fixed-window INCR + PEXPIRE. Returns null if Redis is unavailable or errors (caller falls back). */
export async function redisConsumeRateLimit(opts: {
  key: string;
  windowMs: number;
  max: number;
}): Promise<{ allowed: boolean; retryAfterSec: number } | null> {
  const redis = getRateLimitRedis();
  if (!redis) return null;

  const redisKey = `${REDIS_PREFIX()}:rl:${opts.key}`;
  try {
    const count = await redis.incr(redisKey);
    if (count === 1) {
      await redis.pexpire(redisKey, opts.windowMs);
    }
    if (count > opts.max) {
      const ttlMs = await redis.pttl(redisKey);
      const retryAfterSec = Math.max(1, Math.ceil((ttlMs > 0 ? ttlMs : opts.windowMs) / 1000));
      return { allowed: false, retryAfterSec };
    }
    return { allowed: true, retryAfterSec: 0 };
  } catch {
    return null;
  }
}

/**
 * Give back one unit consumed by redisConsumeRateLimit (e.g. a successful PIN check). Only
 * decrements a key that still exists, so an expired window is never resurrected without a TTL.
 */
export async function redisRefundRateLimit(key: string): Promise<boolean> {
  const redis = getRateLimitRedis();
  if (!redis) return false;
  const redisKey = `${REDIS_PREFIX()}:rl:${key}`;
  try {
    await redis.eval(
      "if redis.call('EXISTS', KEYS[1]) == 1 and tonumber(redis.call('GET', KEYS[1])) > 0 then return redis.call('DECR', KEYS[1]) end return -1",
      1,
      redisKey,
    );
    return true;
  } catch {
    return false;
  }
}
