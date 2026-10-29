/** @vitest-environment node */
/**
 * READY-1 (found by the load benchmark, 2026-10-29): invalidating a child's cached recommendations must remove them.
 * The scan pattern lacked the rule-set segment the keys are written under, so it matched nothing and a learner
 * profile edit (which changes no key) stayed invisible until the cache expired. Runs against real Redis.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runBehaviorPipeline } from "../../shared/behavior/engine/pipeline";

const redisUrl = process.env.REDIS_URL?.trim();
const describeRedis = redisUrl ? describe : describe.skip;

describeRedis("pipeline cache invalidation (real Redis)", () => {
  let cache: typeof import("../../server/behaviorPipelineCache");
  beforeAll(async () => {
    vi.stubEnv("REDIS_PREFIX", `auxel-test-${process.pid}-${Date.now()}`);
    vi.resetModules();
    cache = await import("../../server/behaviorPipelineCache");
  });
  afterAll(() => vi.unstubAllEnvs());

  const input = (childId: number) => ({ childId, behaviorEvents: [], tabletEvents: [], windowDays: 28, behaviorDataRevision: 3 }) as never;
  const result = runBehaviorPipeline({ childId: 41, behaviorEvents: [], tabletEvents: [], windowDays: 28 });

  it("removes the child's cached result and leaves other children's", async () => {
    const mine = cache.pipelineCacheKeyForInput(input(41));
    const theirs = cache.pipelineCacheKeyForInput(input(42));
    await cache.setCachedPipelineResult(mine, result);
    await cache.setCachedPipelineResult(theirs, result);
    expect(await cache.getCachedPipelineResult(mine)).not.toBeNull();

    await cache.invalidatePipelineCache(41);

    expect(await cache.getCachedPipelineResult(mine)).toBeNull();
    expect(await cache.getCachedPipelineResult(theirs)).not.toBeNull();
    await cache.invalidatePipelineCache(42);
  });
});
