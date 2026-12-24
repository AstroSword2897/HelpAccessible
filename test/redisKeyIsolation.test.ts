/**
 * TEST-1 (docs/backlog/TEST-1-redis-key-isolation.md): with a shared Redis, test files running in parallel must not
 * share session or rate-limit keys, because each file's memory storage restarts user ids at 1.
 */
import { describe, expect, it } from "vitest";

describe("Redis keys in a test run", () => {
  it("use this worker's own prefix, never the production default", () => {
    const prefix = process.env.REDIS_PREFIX;
    expect(prefix).toBe(`auxel-test-${process.pid}-${process.env.VITEST_POOL_ID ?? "0"}`);
    expect(prefix).not.toBe("auxel");
  });
});
