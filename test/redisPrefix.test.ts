/** @vitest-environment node */
/** TEST-1: each test file gets its own Redis key prefix, so files running at the same time never share keys. */
import { describe, expect, it } from "vitest";
import { newRedisPrefix } from "./redisPrefixValue";

describe("Redis key prefix per test file (TEST-1)", () => {
  it("this file runs with its own prefix, not the shared 'auxel'", () => {
    expect(process.env.REDIS_PREFIX).toMatch(/^auxel-test-[0-9a-f]{12}$/);
  });

  it("each call gives a new prefix", () => {
    expect(newRedisPrefix()).not.toBe(newRedisPrefix());
  });
});
