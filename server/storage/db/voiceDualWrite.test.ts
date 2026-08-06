import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../log", () => ({
  logger: {
    debug: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../../observability/metrics", () => ({
  recordVoiceDualWriteAttempt: vi.fn(),
}));

import { recordVoiceDualWriteAttempt } from "../../observability/metrics";
import {
  isVoiceObjectDualWriteEnabled,
  isVoiceSchemaDualWriteEnabled,
  withVoiceShadow,
} from "./voiceDualWrite";

describe("voiceDualWrite", () => {
  beforeEach(() => {
    delete process.env.VOICE_SCHEMA_DUAL_WRITE;
    delete process.env.VOICE_OBJECT_DUAL_WRITE;
  });

  afterEach(() => {
    delete process.env.VOICE_SCHEMA_DUAL_WRITE;
    delete process.env.VOICE_OBJECT_DUAL_WRITE;
    vi.clearAllMocks();
  });

  it("keeps both transitions disabled by default", () => {
    expect(isVoiceSchemaDualWriteEnabled()).toBe(false);
    expect(isVoiceObjectDualWriteEnabled()).toBe(false);
  });

  it("accepts explicit truthy flag spellings", () => {
    for (const value of ["1", "true", "YES", "on"]) {
      process.env.VOICE_SCHEMA_DUAL_WRITE = value;
      process.env.VOICE_OBJECT_DUAL_WRITE = value;
      expect(isVoiceSchemaDualWriteEnabled()).toBe(true);
      expect(isVoiceObjectDualWriteEnabled()).toBe(true);
    }
  });

  it("does not execute a shadow mutation while disabled", async () => {
    const mutation = vi.fn(async () => undefined);

    await withVoiceShadow("enrollments", "update", mutation);

    expect(mutation).not.toHaveBeenCalled();
    expect(recordVoiceDualWriteAttempt).not.toHaveBeenCalled();
  });

  it("records successful enabled mutations", async () => {
    process.env.VOICE_SCHEMA_DUAL_WRITE = "true";
    const mutation = vi.fn(async () => undefined);

    await withVoiceShadow("voice_usage_events", "insert", mutation);

    expect(mutation).toHaveBeenCalledOnce();
    expect(recordVoiceDualWriteAttempt).toHaveBeenCalledWith({
      table: "voice_usage_events",
      operation: "insert",
      status: "success",
    });
  });

  it("records failures and rethrows them", async () => {
    process.env.VOICE_SCHEMA_DUAL_WRITE = "true";
    const failure = new Error("shadow unavailable");

    await expect(
      withVoiceShadow("pronunciation_overrides", "delete", async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(recordVoiceDualWriteAttempt).toHaveBeenCalledWith({
      table: "pronunciation_overrides",
      operation: "delete",
      status: "failure",
    });
  });
});
