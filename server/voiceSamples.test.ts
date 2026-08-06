import { afterEach, describe, expect, it, vi } from "vitest";
import { rmSync } from "fs";
import { join } from "path";

const OBJECT_STORE_ROOT = join(process.cwd(), "uploads", "object-store");
const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  rmSync(OBJECT_STORE_ROOT, { recursive: true, force: true });
  vi.doUnmock("@shared/objectStore");
  vi.doUnmock("./log");
  vi.doUnmock("./observability/metrics");
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("voice sample storage", () => {
  it("stores and retrieves voice samples through the shared object-store path", async () => {
    process.env.NODE_ENV = "development";
    delete process.env.OBJECT_STORE_BUCKET;

    const { storeVoiceSample, getVoiceSample, deleteVoiceSample } = await import("./voiceSamples");
    const sampleBuffer = Buffer.from("sample-audio-bytes");

    await storeVoiceSample(7, sampleBuffer, "audio/webm");

    const loaded = await getVoiceSample(7);
    expect(loaded?.mime).toBe("audio/webm");
    expect(loaded?.buffer.equals(sampleBuffer)).toBe(true);

    await deleteVoiceSample(7);
    await expect(getVoiceSample(7)).resolves.toBeUndefined();
  });

  it("writes both keys and uses the namespaced key only as a fallback", async () => {
    process.env.NODE_ENV = "development";
    process.env.VOICE_OBJECT_DUAL_WRITE = "true";
    delete process.env.VOICE_SCHEMA_DUAL_WRITE;
    delete process.env.OBJECT_STORE_BUCKET;

    const { getObjectStore } = await import("@shared/objectStore");
    const { storeVoiceSample, getVoiceSample, deleteVoiceSample } = await import("./voiceSamples");
    const sampleBuffer = Buffer.from("dual-written-audio");

    await storeVoiceSample(8, sampleBuffer, "audio/webm");

    const objectStore = getObjectStore();
    await expect(objectStore.getObject("voice-samples/8.webm")).resolves.toBeTruthy();
    await expect(objectStore.getObject("voice/voice-samples/8.webm")).resolves.toBeTruthy();

    await objectStore.deleteObject("voice-samples/8.webm");
    const fallback = await getVoiceSample(8);
    expect(fallback?.buffer.equals(sampleBuffer)).toBe(true);

    const replacement = Buffer.from("replacement-m4a-audio");
    await storeVoiceSample(8, replacement, "audio/mp4");
    const replaced = await getVoiceSample(8);
    expect(replaced?.mime).toBe("audio/mp4");
    expect(replaced?.buffer.equals(replacement)).toBe(true);
    await expect(objectStore.getObject("voice-samples/8.webm")).resolves.toBeNull();
    await expect(objectStore.getObject("voice/voice-samples/8.webm")).resolves.toBeNull();

    await deleteVoiceSample(8);
    await expect(objectStore.getObject("voice/voice-samples/8.m4a")).resolves.toBeNull();
  });

  it("restores the legacy object when the namespaced write fails", async () => {
    process.env.NODE_ENV = "development";
    process.env.VOICE_OBJECT_DUAL_WRITE = "true";
    delete process.env.VOICE_SCHEMA_DUAL_WRITE;

    const legacyKey = "voice-samples/9.m4a";
    const previous = Buffer.from("previous-audio");
    const objects = new Map([
      [legacyKey, { key: legacyKey, body: previous, contentType: "audio/mp4", metadata: null }],
    ]);
    const objectStore = {
      getObject: vi.fn(async (key: string) => objects.get(key) ?? null),
      putObject: vi.fn(async (args: { key: string; body: Buffer | string }) => {
        const body = Buffer.isBuffer(args.body) ? args.body : Buffer.from(args.body);
        if (args.key.startsWith("voice/")) throw new Error("namespaced write unavailable");
        objects.set(args.key, { key: args.key, body, contentType: "audio/mp4", metadata: null });
        return { key: args.key, sizeBytes: body.length };
      }),
      deleteObject: vi.fn(async (key: string) => {
        objects.delete(key);
      }),
      getObjectMetadata: vi.fn(),
    };
    vi.doMock("@shared/objectStore", () => ({ getObjectStore: () => objectStore }));
    vi.doMock("./log", () => ({ logger: { error: vi.fn() } }));
    vi.doMock("./observability/metrics", () => ({
      recordVoiceObjectDualWriteAttempt: vi.fn(),
      recordVoiceObjectReadFallback: vi.fn(),
    }));

    const { storeVoiceSample } = await import("./voiceSamples");
    await expect(
      storeVoiceSample(9, Buffer.from("replacement-audio"), "audio/mp4"),
    ).rejects.toThrow("namespaced write unavailable");

    expect(objects.get(legacyKey)?.body.equals(previous)).toBe(true);
    expect(objects.has("voice/voice-samples/9.m4a")).toBe(false);
  });
});
