/** @vitest-environment node */
/**
 * S3-4 §2.6 (plan 6A.5 starter metrics 4-5): account deletion is observable, with bounded labels only.
 */
import { metrics } from "@opentelemetry/api";
import { MeterProvider, MetricReader } from "@opentelemetry/sdk-metrics";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {}
  protected async onShutdown(): Promise<void> {}
}

type Point = { attributes: Record<string, unknown>; value: unknown };

async function points(reader: CollectingReader, name: string): Promise<Point[]> {
  const { resourceMetrics } = await reader.collect();
  return resourceMetrics.scopeMetrics
    .flatMap((scope) => scope.metrics)
    .filter((metric) => metric.descriptor.name === name)
    .flatMap((metric) => metric.dataPoints.map((p) => ({ attributes: p.attributes, value: p.value })));
}

const sum = (ps: Point[], attrs: Record<string, string>) =>
  ps.filter((p) => Object.entries(attrs).every(([k, v]) => p.attributes[k] === v)).reduce((n, p) => n + Number(p.value), 0);

const ALLOWED_LABELS: Record<string, string[]> = {
  "deletion.jobs": ["state"],
  "deletion.store_ack": ["store", "outcome"],
  "deletion.oldest_pending": ["store"],
};

describe("account deletion metrics (S3-4)", () => {
  const reader = new CollectingReader();
  let mod: {
    deleteAccount: typeof import("../accountDeletion/deleteAccount").deleteAccount;
    MemoryStorage: typeof import("../storage").MemoryStorage;
    sweepObjects: typeof import("../accountDeletion/pendingObjectDeletions").sweepPendingObjectDeletions;
  };

  beforeAll(async () => {
    metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
    vi.resetModules();
    mod = {
      deleteAccount: (await import("../accountDeletion/deleteAccount")).deleteAccount,
      MemoryStorage: (await import("../storage")).MemoryStorage,
      sweepObjects: (await import("../accountDeletion/pendingObjectDeletions")).sweepPendingObjectDeletions,
    };
  });
  afterAll(() => metrics.disable());

  async function family(storage: InstanceType<typeof mod.MemoryStorage>) {
    const user = await storage.createUser({ email: `m-${Math.random()}@example.com`, passwordHash: "h", name: "M", role: "caregiver" });
    await storage.createChildProfile({ userId: user.id, name: "kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    return user.id;
  }

  const deps = (deleteObject: (key: string) => Promise<void>) => ({
    aacViaService: () => false,
    revokeSessions: async () => undefined,
    voiceSampleKeys: (childId: number) => [`voice/${childId}.webm`],
    forgetVoiceSample: () => undefined,
    deleteObject,
    voiceEmbeddingItems: async () => [{ kind: "enrollment" as const, itemId: "c".repeat(64) }],
    deleteVoiceEmbeddings: async () => undefined,
  });

  it("counts a deletion's stages, its duration and each store's acknowledgement", async () => {
    const storage = new mod.MemoryStorage();
    await mod.deleteAccount(storage, await family(storage), deps(async () => undefined));

    const jobs = await points(reader, "deletion.jobs");
    expect(sum(jobs, { state: "requested" })).toBe(1);
    expect(sum(jobs, { state: "rows_deleted" })).toBe(1);
    expect(sum(jobs, { state: "complete" })).toBe(1);
    const acks = await points(reader, "deletion.store_ack");
    expect(sum(acks, { store: "object_store", outcome: "success" })).toBe(1);
    expect(sum(acks, { store: "voice_embeddings", outcome: "success" })).toBe(1);
    const duration = await points(reader, "deletion.duration");
    expect(duration.length).toBeGreaterThan(0);
  });

  it("a deletion with something left for the sweeper is counted as pending, and the sweep sets the oldest-pending age", async () => {
    const storage = new mod.MemoryStorage();
    await mod.deleteAccount(storage, await family(storage), deps(async () => Promise.reject(new Error("down"))));

    const jobs = await points(reader, "deletion.jobs");
    expect(sum(jobs, { state: "pending" })).toBe(1);
    expect(sum(await points(reader, "deletion.store_ack"), { store: "object_store", outcome: "failure" })).toBe(1);

    await mod.sweepObjects(storage, async () => Promise.reject(new Error("still down")));
    const oldest = await points(reader, "deletion.oldest_pending");
    expect(oldest.find((p) => p.attributes.store === "object_store")?.value).toEqual(expect.any(Number));
  });

  it("a deletion that fails before the rows go is counted as failed", async () => {
    const storage = new mod.MemoryStorage();
    const userId = await family(storage);
    vi.spyOn(storage, "deleteAccountData").mockRejectedValueOnce(new Error("database down"));
    await expect(mod.deleteAccount(storage, userId, deps(async () => undefined))).rejects.toThrow();
    expect(sum(await points(reader, "deletion.jobs"), { state: "failed" })).toBe(1);
  });

  it("uses only its declared, bounded labels: never an id", async () => {
    for (const [name, allowed] of Object.entries(ALLOWED_LABELS)) {
      for (const p of await points(reader, name)) {
        expect(Object.keys(p.attributes).filter((k) => !allowed.includes(k)), name).toEqual([]);
      }
    }
  });
});
