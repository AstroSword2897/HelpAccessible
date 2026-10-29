/** @vitest-environment node */
/**
 * READY-1 §1 on Postgres: Done while an idea rests is recorded once, even when the requests arrive together. The
 * check and the insert run under a transaction lock per child and idea.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;
const REST_MS = 24 * 3_600_000;

describeSystem("intervention completion once (Postgres)", () => {
  beforeAll(() => setStorageForTests(new DatabaseStorage()));
  afterAll(() => resetStorageForTests());

  it("ten simultaneous Done requests during the rest record one completion, round after round", async () => {
    // Warm the pool so the requests really overlap; on a cold pool each waits for a new connection and they serialize.
    await Promise.all(Array.from({ length: 12 }, () => storage.getUserById(1)));
    for (let round = 0; round < 3; round++) {
      const stamp = `${Date.now()}-${round}-${Math.random().toString(36).slice(2, 7)}`;
      const caregiver = await storage.createUser({ email: `once-${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
      const child = await storage.createChildProfile({ userId: caregiver.id, name: `once-${stamp}`, avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" } as never);
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          storage.recordInterventionCompletionOnce(
            child.id,
            { interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", completedAt: new Date(Date.now() + i), source: "manual" },
            REST_MS,
          ),
        ),
      );
      const stored = (await storage.getCompletionsSince(child.id, new Date(0))).filter((c) => c.interventionId === "PRE_TRANSITION_VISUAL_SCHEDULE");
      expect(stored).toHaveLength(1);
      expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
      expect(new Set(results.map((r) => r.completion.id))).toEqual(new Set([stored[0].id]));
    }
  });

  it("a completion after the rest is recorded", async () => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const caregiver = await storage.createUser({ email: `once-b-${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
    const child = await storage.createChildProfile({ userId: caregiver.id, name: `once-b-${stamp}`, avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" } as never);
    const iv = { interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", source: "manual" as const };
    const first = await storage.recordInterventionCompletionOnce(child.id, { ...iv, completedAt: new Date(Date.now() - REST_MS - 60_000) }, REST_MS);
    const second = await storage.recordInterventionCompletionOnce(child.id, { ...iv, completedAt: new Date() }, REST_MS);
    expect([first.duplicate, second.duplicate]).toEqual([false, false]);
  });
});
