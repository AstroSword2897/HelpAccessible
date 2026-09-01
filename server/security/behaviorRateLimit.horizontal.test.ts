import { afterEach, describe, expect, it } from "vitest";
import { redisConsumeRateLimit, resetRateLimitRedisForTests, setRateLimitRedisForTests } from "./rateLimitRedis";

class FakeRedis {
  private counts = new Map<string, number>();
  async incr(key: string): Promise<number> {
    const next = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, next);
    return next;
  }
  async pexpire(): Promise<number> {
    return 1;
  }
  async pttl(): Promise<number> {
    return 60_000;
  }
}

describe("horizontal rate limit (shared Redis store)", () => {
  afterEach(() => {
    resetRateLimitRedisForTests();
  });

  it("two consumers sharing Redis enforce one logical limit", async () => {
    setRateLimitRedisForTests(new FakeRedis() as never);
    const key = "behavior:write:u:42";
    const first = await redisConsumeRateLimit({ key, windowMs: 60_000, max: 2 });
    const second = await redisConsumeRateLimit({ key, windowMs: 60_000, max: 2 });
    const third = await redisConsumeRateLimit({ key, windowMs: 60_000, max: 2 });
    expect(first?.allowed).toBe(true);
    expect(second?.allowed).toBe(true);
    expect(third?.allowed).toBe(false);
  });
});
