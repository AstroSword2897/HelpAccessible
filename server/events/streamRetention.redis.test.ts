/** @vitest-environment node */
/**
 * S3-4 §2.4 against a real Redis (skipped without REDIS_URL): the write cap, the 30-day trim and the
 * deleted-account cleanup use real stream commands. Uses its own key prefix and removes it afterwards.
 */
import { randomUUID } from "node:crypto";
import Redis from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { publishEvent } from "@shared/events/publish";
import { eventsStreamKey } from "@shared/events/keys";
import type { AuxelEvent } from "@shared/events/schemas";
import { MemoryStorage } from "../storage";
import { runStreamRetention } from "./streamRetention";

const url = process.env.REDIS_URL?.trim();
const DAY = 24 * 60 * 60 * 1000;

function event(childId: number): AuxelEvent {
  return {
    type: "behavior_event.created.v1",
    eventId: randomUUID(),
    occurredAt: new Date().toISOString(),
    childId,
    payload: { behaviorEventId: 1, severity: "low", antecedent: "a", observedBehavior: "b", consequence: "c" },
  } as AuxelEvent;
}

describe.skipIf(!url)("events stream retention on a real Redis (S3-4)", () => {
  const prefix = `auxel-test-${randomUUID()}`;
  const key = eventsStreamKey(prefix);
  let redis: Redis;

  beforeAll(() => {
    redis = new Redis(url!);
  });
  afterAll(async () => {
    await redis.del(key, `${prefix}:lock:stream-retention`);
    redis.disconnect();
  });

  it("removes old entries and a deleted child's entries, and keeps the rest", async () => {
    const storage = new MemoryStorage();
    const user = await storage.createUser({ email: `r-${Math.random()}@example.com`, passwordHash: "h", name: "R", role: "caregiver" });
    const child = await storage.createChildProfile({ userId: user.id, name: "kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    await storage.deleteAccountData(user.id, []);

    const now = Date.now();
    await redis.xadd(key, `${now - 40 * DAY}-0`, "json", JSON.stringify(event(999_001)));
    await publishEvent(redis, event(child.id), { prefix });
    await publishEvent(redis, event(999_002), { prefix });
    await publishEvent(redis, event(child.id), { prefix });

    const result = await runStreamRetention(redis, storage, { prefix });

    expect(result.ran).toBe(true);
    expect(result.removed).toBe(2);
    const left = (await redis.xrange(key, "-", "+")) as [string, string[]][];
    expect(left.map(([, f]) => (JSON.parse(f[1]) as { childId: number }).childId)).toEqual([999_002]);
    expect(await redis.exists(`${prefix}:lock:stream-retention`)).toBe(0);
  });
});
