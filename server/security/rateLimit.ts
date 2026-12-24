/**
 * Rate limiter (fixed window, by IP).
 * Uses Redis when REDIS_URL is set (shared across replicas); otherwise in-process
 * unless `requireRedis: true` (auth-sensitive paths) — then Redis outage → 503.
 */
import type { Request, Response, NextFunction } from "express";
import { redisConsumeRateLimit, redisRefundRateLimit } from "./rateLimitRedis";
import { syntheticRequestBypassesCaptcha } from "../synthetics/guard";

interface WindowEntry {
  count: number;
  resetAt: number;
}

const windows = new Map<string, WindowEntry>();

/** Clear all windows (Vitest only) — keeps security tests isolated. */
export function resetRateLimitStateForTests(): void {
  if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
    throw new Error("resetRateLimitStateForTests is only for automated tests");
  }
  windows.clear();
}

/** Purge stale entries every 5 minutes to prevent unbounded memory growth. */
setInterval(() => {
  const now = Date.now();
  Array.from(windows.entries()).forEach(([key, entry]) => {
    if (entry.resetAt < now) windows.delete(key);
  });
}, 5 * 60 * 1000).unref();

/**
 * The client address as Express resolves it under the app's `trust proxy` setting (server/index.ts: one proxy).
 * Never the raw first X-Forwarded-For entry: the client writes that one, so reading it let anyone pick a new bucket
 * per request (unlimited password guessing) or another person's bucket (locking them out). E2E-011 / AUDIT-018.
 */
function getIP(req: Request): string {
  return req.ip ?? req.socket?.remoteAddress ?? "unknown";
}

function consumeInProcess(
  key: string,
  windowMs: number,
  max: number,
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = windows.get(key);

  if (!entry || entry.resetAt < now) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  entry.count += 1;
  if (entry.count > max) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

async function consumeRateLimit(
  key: string,
  windowMs: number,
  max: number,
  requireRedis: boolean,
): Promise<
  | { allowed: boolean; retryAfterSec: number; store: "redis" | "memory" }
  | { unavailable: true }
> {
  const redisResult = await redisConsumeRateLimit({ key, windowMs, max });
  if (redisResult) return { ...redisResult, store: "redis" };
  if (requireRedis) return { unavailable: true };
  return { ...consumeInProcess(key, windowMs, max), store: "memory" };
}

function refundInProcess(key: string): void {
  const entry = windows.get(key);
  if (entry && entry.resetAt >= Date.now() && entry.count > 0) entry.count -= 1;
}

export function rateLimit(opts: {
  windowMs: number;
  max: number;
  message?: string;
  keyPrefix?: string;
  /** When true, Redis missing/errors → 503 (no in-process fallback). */
  requireRedis?: boolean;
  keyFn?: (req: Request) => string;
  /**
   * Count only unsuccessful requests (status >= 400): a request that succeeds gives its unit
   * back. For credential checks (PIN) this keeps brute-force protection while a caregiver who
   * keeps entering the correct PIN is never locked out by their own successes.
   */
  refundSuccessfulRequests?: boolean;
}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (syntheticRequestBypassesCaptcha(req)) return next();
    const key = opts.keyFn
      ? opts.keyFn(req)
      : `${opts.keyPrefix ?? "rl"}:${getIP(req)}`;
    const result = await consumeRateLimit(key, opts.windowMs, opts.max, Boolean(opts.requireRedis));

    if ("unavailable" in result) {
      return res.status(503).json({
        code: "rate_limit_unavailable",
        message: "Authentication rate limiting is temporarily unavailable. Please try again shortly.",
      });
    }

    if (!result.allowed) {
      res.set("Retry-After", String(result.retryAfterSec));
      return res.status(429).json({
        message: opts.message ?? "Too many requests. Please wait and try again.",
      });
    }

    if (opts.refundSuccessfulRequests) {
      const store = result.store;
      res.on("finish", () => {
        if (res.statusCode >= 400) return;
        if (store === "redis") void redisRefundRateLimit(key);
        else refundInProcess(key);
      });
    }

    return next();
  };
}

/** Strict limiter for auth endpoints: 10 attempts per 15 min per IP. Requires Redis outside tests. */
export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: "auth",
  message: "Too many authentication attempts. Please wait 15 minutes.",
  requireRedis: process.env.NODE_ENV !== "test" && !process.env.VITEST,
});

/** General API limiter: 300 req per minute per IP (soft Redis fallback OK). */
export const apiRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  keyPrefix: "api",
});

function behaviorUserKey(prefix: string) {
  return (req: Request) => {
    const uid = req.sessionUser?.id;
    if (uid != null) return `${prefix}:u:${uid}`;
    return `${prefix}:ip:${getIP(req)}`;
  };
}

const testOrVitest = process.env.NODE_ENV === "test" || Boolean(process.env.VITEST);

/** ABC writes — Redis-required in production; keyed by userId. */
export const behaviorAbcWriteLimit = rateLimit({
  windowMs: 60_000,
  max: Number(process.env.BEHAVIOR_ABC_RATE_LIMIT_PER_MINUTE) > 0
    ? Number(process.env.BEHAVIOR_ABC_RATE_LIMIT_PER_MINUTE)
    : testOrVitest
      ? 10_000
      : 30,
  keyPrefix: "behavior:write",
  keyFn: behaviorUserKey("behavior:write"),
  requireRedis: !testOrVitest,
  message: "Too many behavior writes. Please wait and try again.",
});

/** V1-9 tile picture saves and removals — keyed by userId; each save carries up to 50 KB. */
export const tileIconWriteLimit = rateLimit({
  windowMs: 60_000,
  max: testOrVitest ? 10_000 : 20,
  keyPrefix: "tile-icon:write",
  keyFn: behaviorUserKey("tile-icon:write"),
  requireRedis: !testOrVitest,
  message: "Too many picture changes. Please wait a minute and try again.",
});

/** Parental PIN verify — keyed by userId, not IP (child and caregiver share the same home network). */
export const parentalPinVerifyRateLimit = rateLimit({
  windowMs: 60_000,
  max: testOrVitest ? 10_000 : 5,
  keyPrefix: "parental-pin",
  keyFn: behaviorUserKey("parental-pin"),
  requireRedis: !testOrVitest,
  // Each exit costs two checks (pin/verify, then child-mode/exit) and successes used to count,
  // so normal use hit the limit and the correct PIN got 429. Only wrong/invalid attempts count.
  refundSuccessfulRequests: true,
  message: "Too many PIN attempts. Please wait a minute and try again.",
});

/**
 * PIN-1 forgot-PIN routes (request a code, use a code) — keyed by userId with their own budget, so a caregiver who
 * just used up the verify limit can still reset. Sends are further limited per account (otpSendRateLimit) and each
 * code allows only PARENTAL_PIN_RESET_CODE_MAX_ATTEMPTS tries.
 */
export const parentalPinResetRateLimit = rateLimit({
  windowMs: 60_000,
  max: testOrVitest ? 10_000 : 10,
  keyPrefix: "parental-pin-reset",
  keyFn: behaviorUserKey("parental-pin-reset"),
  requireRedis: !testOrVitest,
  message: "Too many PIN reset attempts. Please wait a minute and try again.",
});

export const behaviorReadRateLimit = rateLimit({
  windowMs: 60_000,
  max: Number(process.env.BEHAVIOR_RECOMMENDATION_RATE_LIMIT_PER_MINUTE) > 0
    ? Number(process.env.BEHAVIOR_RECOMMENDATION_RATE_LIMIT_PER_MINUTE)
    : testOrVitest
      ? 10_000
      : 120,
  keyPrefix: "behavior:read",
  keyFn: behaviorUserKey("behavior:read"),
  requireRedis: !testOrVitest,
  message: "Too many recommendation requests. Please wait and try again.",
});

/**
 * AAC tablet-event ingest via /api/aac/* — keyed by userId. The client flushes at most one
 * 25-event batch every 2s per device (~30/min), so 120/min leaves room for a few devices on
 * one caregiver account. Soft Redis fallback: a Redis blip must not stop tablet sync.
 */
export function createAacIngestRateLimit(max: number) {
  return rateLimit({
    windowMs: 60_000,
    max,
    keyPrefix: "aac:ingest",
    keyFn: behaviorUserKey("aac:ingest"),
    message: "Too many tablet event uploads. Please wait and try again.",
  });
}

export const aacIngestRateLimit = createAacIngestRateLimit(
  Number(process.env.AAC_INGEST_RATE_LIMIT_PER_MINUTE) > 0
    ? Number(process.env.AAC_INGEST_RATE_LIMIT_PER_MINUTE)
    : testOrVitest
      ? 10_000
      : 120,
);
