import { afterEach, describe, expect, it, vi } from "vitest";
import { rmSync } from "fs";
import { join } from "path";

const OBJECT_STORE_ROOT = join(process.cwd(), "uploads", "object-store");
const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  rmSync(OBJECT_STORE_ROOT, { recursive: true, force: true });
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
});

