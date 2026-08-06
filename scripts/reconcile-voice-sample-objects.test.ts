import { describe, expect, it, vi } from "vitest";
import type { ObjectStore, ObjectStoreObject } from "../server/objectStore";
import { reconcileVoiceSampleObjects } from "./reconcile-voice-sample-objects";

function memoryObjectStore(initial: ObjectStoreObject[]): {
  objectStore: ObjectStore;
  objects: Map<string, ObjectStoreObject>;
} {
  const objects = new Map(initial.map((object) => [object.key, object]));
  return {
    objects,
    objectStore: {
      getObject: vi.fn(async (key) => objects.get(key) ?? null),
      putObject: vi.fn(async (args) => {
        const body = Buffer.isBuffer(args.body) ? args.body : Buffer.from(args.body);
        objects.set(args.key, {
          key: args.key,
          body,
          contentType: args.contentType ?? null,
          metadata: args.metadata ?? null,
        });
        return { key: args.key, sizeBytes: body.length };
      }),
      deleteObject: vi.fn(async (key) => {
        objects.delete(key);
      }),
      getObjectMetadata: vi.fn(),
    },
  };
}

describe("voice sample object reconciliation", () => {
  it("reports mismatches without modifying storage in check mode", async () => {
    const legacy = {
      key: "voice-samples/7.m4a",
      body: Buffer.from("voice-seven"),
      contentType: "audio/mp4",
      metadata: null,
    };
    const { objectStore, objects } = memoryObjectStore([legacy]);
    const updateObjectKey = vi.fn();

    const summary = await reconcileVoiceSampleObjects({
      rows: [{ childId: 7, referenceAudioUrl: "/api/voice/sample", referenceObjectKey: null }],
      objectStore,
      write: false,
      updateObjectKey,
    });

    expect(summary).toEqual({ checked: 1, repaired: 0, unresolved: 1 });
    expect(objects.has("voice/voice-samples/7.m4a")).toBe(false);
    expect(updateObjectKey).not.toHaveBeenCalled();
  });

  it("copies legacy audio and records its canonical key in write mode", async () => {
    const legacy = {
      key: "voice-samples/8.webm",
      body: Buffer.from("voice-eight"),
      contentType: "audio/webm",
      metadata: null,
    };
    const { objectStore, objects } = memoryObjectStore([legacy]);
    const updateObjectKey = vi.fn(async () => undefined);

    const summary = await reconcileVoiceSampleObjects({
      rows: [{ childId: 8, referenceAudioUrl: "/api/voice/sample", referenceObjectKey: null }],
      objectStore,
      write: true,
      updateObjectKey,
    });

    expect(summary).toEqual({ checked: 1, repaired: 1, unresolved: 0 });
    expect(objects.get("voice/voice-samples/8.webm")?.body.equals(legacy.body)).toBe(true);
    expect(updateObjectKey).toHaveBeenCalledWith(8, "voice/voice-samples/8.webm");
  });

  it("removes orphaned keys when enrollment metadata no longer references audio", async () => {
    const orphan = {
      key: "voice/voice-samples/9.wav",
      body: Buffer.from("orphan"),
      contentType: "audio/wav",
      metadata: { childId: "9", kind: "voice-sample" },
    };
    const { objectStore, objects } = memoryObjectStore([orphan]);
    const updateObjectKey = vi.fn(async () => undefined);

    const summary = await reconcileVoiceSampleObjects({
      rows: [{ childId: 9, referenceAudioUrl: null, referenceObjectKey: orphan.key }],
      objectStore,
      write: true,
      updateObjectKey,
    });

    expect(summary).toEqual({ checked: 1, repaired: 1, unresolved: 0 });
    expect(objects.size).toBe(0);
    expect(updateObjectKey).toHaveBeenCalledWith(9, null);
  });
});
