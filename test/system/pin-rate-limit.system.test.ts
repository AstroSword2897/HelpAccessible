/** @vitest-environment node */
/**
 * Gate V: parental PIN limiter refunds successful checks on the real Redis store (the
 * production path), and never drives a window negative or resurrects an expired key.
 */
import express from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rateLimit } from "../../server/security/rateLimit";
import { getRateLimitRedis, resetRateLimitRedisForTests } from "../../server/security/rateLimitRedis";

const hasRedis = Boolean(process.env.REDIS_URL?.trim());
const describeRedis = hasRedis ? describe : describe.skip;

describeRedis("parental PIN rate limit on Redis", () => {
  // Vitest keeps limits in-process unless a test opts in; this test must exercise real Redis.
  beforeAll(() => {
    process.env.RATE_LIMIT_REDIS_IN_TESTS = "1";
    resetRateLimitRedisForTests();
  });
  afterAll(() => {
    resetRateLimitRedisForTests();
    delete process.env.RATE_LIMIT_REDIS_IN_TESTS;
  });

  it("counts only failed checks", async () => {
    const key = `parental-pin:u:sys-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const app = express();
    app.use(express.json());
    app.post(
      "/pin",
      rateLimit({ windowMs: 60_000, max: 5, keyFn: () => key, requireRedis: true, refundSuccessfulRequests: true }),
      (req, res) => (req.body.correct ? res.json({ ok: true }) : res.status(401).json({ ok: false })),
    );
    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/pin`;
    const check = async (correct: boolean) => {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ correct }) });
      await res.text();
      await new Promise((r) => setTimeout(r, 20));
      return res.status;
    };
    try {
      const redis = getRateLimitRedis();
      expect(redis).not.toBeNull();
      await redis!.ping();
      for (let i = 0; i < 10; i += 1) expect(await check(true)).toBe(200);
      const prefix = process.env.REDIS_PREFIX?.trim() || "auxel";
      expect(Number(await redis!.get(`${prefix}:rl:${key}`))).toBe(0);
      for (let i = 0; i < 5; i += 1) expect(await check(false)).toBe(401);
      expect(await check(true)).toBe(429);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
