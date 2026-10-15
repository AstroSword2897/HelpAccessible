import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";
import { rateLimit, resetRateLimitStateForTests } from "./rateLimit";
import {
  resetRateLimitRedisForTests,
  setRateLimitRedisForTests,
  redisConsumeRateLimit,
} from "./rateLimitRedis";
import { checkOtpSendRateLimit, resetOtpSendRateLimitForTests } from "./otpSendRateLimit";

describe("redisConsumeRateLimit", () => {
  beforeEach(() => {
    resetRateLimitRedisForTests();
    resetRateLimitStateForTests();
    resetOtpSendRateLimitForTests();
  });

  afterEach(() => {
    resetRateLimitRedisForTests();
    resetRateLimitStateForTests();
    resetOtpSendRateLimitForTests();
  });

  it("returns null when Redis is not configured", async () => {
    setRateLimitRedisForTests(null);
    await expect(
      redisConsumeRateLimit({ key: "t:1", windowMs: 60_000, max: 3 }),
    ).resolves.toBeNull();
  });

  it("increments and blocks via Redis when available", async () => {
    const store = new Map<string, number>();
    const ttl = new Map<string, number>();
    const redis = {
      incr: vi.fn(async (key: string) => {
        const next = (store.get(key) ?? 0) + 1;
        store.set(key, next);
        return next;
      }),
      pexpire: vi.fn(async (key: string, ms: number) => {
        ttl.set(key, ms);
        return 1;
      }),
      pttl: vi.fn(async (key: string) => ttl.get(key) ?? 30_000),
    };
    setRateLimitRedisForTests(redis as never);

    await expect(
      redisConsumeRateLimit({ key: "auth:1.2.3.4", windowMs: 60_000, max: 2 }),
    ).resolves.toEqual({ allowed: true, retryAfterSec: 0 });
    // The window starts on the first hit, with the configured length, on this key...
    expect(redis.pexpire).toHaveBeenCalledTimes(1);
    expect(redis.pexpire).toHaveBeenCalledWith(expect.stringMatching(/:rl:auth:1\.2\.3\.4$/), 60_000);
    await expect(
      redisConsumeRateLimit({ key: "auth:1.2.3.4", windowMs: 60_000, max: 2 }),
    ).resolves.toEqual({ allowed: true, retryAfterSec: 0 });
    await expect(
      redisConsumeRateLimit({ key: "auth:1.2.3.4", windowMs: 60_000, max: 2 }),
    ).resolves.toEqual({ allowed: false, retryAfterSec: 60 });
    // ...and later hits never restart or extend it.
    expect(redis.pexpire).toHaveBeenCalledTimes(1);
  });

  it("falls back to in-process when Redis throws and requireRedis is false", async () => {
    const redis = {
      incr: vi.fn(async () => {
        throw new Error("redis down");
      }),
    };
    setRateLimitRedisForTests(redis as never);

    const limiter = rateLimit({ windowMs: 60_000, max: 1, keyPrefix: "fallback" });
    const next = vi.fn() as NextFunction;
    const req = {
      headers: {},
      socket: { remoteAddress: "10.0.0.1" },
    } as Request;

    await limiter(req, {} as Response, next);
    expect(next).toHaveBeenCalledTimes(1);

    const res = {
      status: vi.fn().mockReturnThis(),
      set: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;
    next.mockClear();
    await limiter(req, res, next);
    expect(res.status).toHaveBeenCalledWith(429);
  });

  it("returns 503 when Redis is down and requireRedis is true", async () => {
    setRateLimitRedisForTests(null);
    const limiter = rateLimit({
      windowMs: 60_000,
      max: 10,
      keyPrefix: "auth-strict",
      requireRedis: true,
    });
    const next = vi.fn() as NextFunction;
    const res = {
      status: vi.fn().mockReturnThis(),
      set: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;
    const req = {
      headers: {},
      socket: { remoteAddress: "10.0.0.2" },
    } as Request;

    await limiter(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: "rate_limit_unavailable" }),
    );
  });

  it("shares OTP send limits through Redis", async () => {
    const store = new Map<string, number>();
    const redis = {
      incr: vi.fn(async (key: string) => {
        const next = (store.get(key) ?? 0) + 1;
        store.set(key, next);
        return next;
      }),
      pexpire: vi.fn(async () => 1),
      pttl: vi.fn(async () => 120_000),
    };
    setRateLimitRedisForTests(redis as never);

    expect(await checkOtpSendRateLimit("a@example.com")).toEqual({ ok: true });
    expect(await checkOtpSendRateLimit("a@example.com")).toEqual({ ok: true });
    expect(await checkOtpSendRateLimit("a@example.com")).toEqual({ ok: true });
    const blocked = await checkOtpSendRateLimit("a@example.com");
    expect(blocked.ok).toBe(false);
  });
});
