/**
 * Proves the monolith's own call sites (not voice-api's tests, not the
 * client's tests) actually reach a live voice-api + real database when
 * VOICE_API_ENABLED is set — the literal deliverable of "point monolith at
 * voice-api via typed client + feature flag."
 */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { rmSync } from "fs";
import { join } from "path";

const hasVoiceDatabase = Boolean(process.env.VOICE_API_DATABASE_URL?.trim());
const describeWithDatabase = hasVoiceDatabase ? describe : describe.skip;
const OBJECT_STORE_ROOT = join(process.cwd(), "uploads", "object-store");
const TOKEN = "feature-flag-integration-token";
const originalEnv = { ...process.env };

let server: Server | undefined;

describeWithDatabase("monolith call sites with VOICE_API_ENABLED=true", () => {
  beforeAll(async () => {
    const { createVoiceApiApp } = await import("../voice-api/src/app");
    const app = createVoiceApiApp({
      token: TOKEN,
      upstreamUrl: "http://unused-in-this-suite:8080",
      upstreamTimeoutMs: 2_000,
    });
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server!.once("listening", resolve));
    const address = server.address() as AddressInfo;

    process.env.VOICE_API_ENABLED = "true";
    process.env.VOICE_API_URL = `http://127.0.0.1:${address.port}`;
    process.env.VOICE_API_TOKEN = TOKEN;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    process.env = { ...originalEnv };
    const dbModule = await import("../voice-api/src/db");
    await dbModule.voicePool?.end();
  });

  afterEach(() => {
    rmSync(OBJECT_STORE_ROOT, { recursive: true, force: true });
  });

  it("storeVoiceSample/getVoiceSample/deleteVoiceSample reach voice-api", async () => {
    const { storeVoiceSample, getVoiceSample, deleteVoiceSample } = await import("./voiceSamples");
    const childId = 750_001;
    const buffer = Buffer.from("flag-integration-sample");

    await storeVoiceSample(childId, buffer, "audio/wav");
    const loaded = await getVoiceSample(childId);
    expect(loaded?.buffer.equals(buffer)).toBe(true);

    await deleteVoiceSample(childId);
    await expect(getVoiceSample(childId)).resolves.toBeUndefined();
  });

  it("recordBehavioralVoiceEvent enforces consent via voice.enrollments, not the board JSON", async () => {
    const { recordBehavioralVoiceEvent, recordSystemVoiceEvent } = await import("./voiceTelemetry");
    const { storage } = await import("./storage");
    const childId = 750_002;

    // board says consent was given, but voice.enrollments has no row for this
    // child yet — voice-api's own consent check must win when the flag is on.
    const result = await recordBehavioralVoiceEvent(storage, {
      childId,
      eventType: "tts_requested",
      provider: "browser",
      board: { icons: {}, voice: { caregiverConsentAt: new Date().toISOString() } },
    });
    expect(result).toEqual({ ok: false, reason: "consent_required" });

    await expect(
      recordSystemVoiceEvent(storage, {
        component: "node_proxy",
        eventType: "request_completed",
        provider: "server",
      }),
    ).resolves.toBeUndefined();
  });

  it("pronunciation store functions round-trip through voice-api", async () => {
    const { listPronunciationOverrides, upsertPronunciationOverride, deletePronunciationOverride } =
      await import("./pronunciation/store");
    const childId = 750_003;
    const term = `flag-term-${childId}`;

    const created = await upsertPronunciationOverride({
      childId,
      term,
      spoken: "flag form",
      source: "caregiver",
    });
    const listed = await listPronunciationOverrides(childId);
    expect(listed.some((row) => row.id === created.id)).toBe(true);

    await expect(deletePronunciationOverride(created.id, childId)).resolves.toBe(true);
  });
});
