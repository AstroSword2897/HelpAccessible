/** Proves shared/voiceApiClient.ts and this service's routes actually agree with each other. */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { rmSync } from "fs";
import { join } from "path";
import { VoiceApiClient } from "@shared/voiceApiClient";
import { createVoiceApiApp } from "./app";

const hasVoiceDatabase = Boolean(process.env.VOICE_API_DATABASE_URL?.trim());
const describeWithDatabase = hasVoiceDatabase ? describe : describe.skip;
const OBJECT_STORE_ROOT = join(process.cwd(), "uploads", "object-store");
const TOKEN = "voice-api-client-test-token";

let server: Server | undefined;
let client: VoiceApiClient;

describeWithDatabase("VoiceApiClient against a live voice-api", () => {
  let pool: NonNullable<typeof import("./db").voicePool>;

  beforeAll(async () => {
    const dbModule = await import("./db");
    if (!dbModule.voicePool) throw new Error("voice database unavailable");
    pool = dbModule.voicePool;

    const app = createVoiceApiApp({
      token: TOKEN,
      upstreamUrl: "http://unused-in-this-suite:8080",
      upstreamTimeoutMs: 2_000,
    });
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server!.once("listening", resolve));
    const address = server.address() as AddressInfo;
    client = new VoiceApiClient(`http://127.0.0.1:${address.port}`, TOKEN);
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    await pool?.end();
  });

  afterEach(() => {
    rmSync(OBJECT_STORE_ROOT, { recursive: true, force: true });
  });

  it("round-trips a voice sample through the client", async () => {
    const childId = 740_001;
    await client.putSample(childId, new Uint8Array([1, 2, 3, 4]), "audio/wav");

    const sample = await client.getSample(childId);
    expect(sample?.mime).toBe("audio/wav");
    expect(Array.from(sample!.buffer)).toEqual([1, 2, 3, 4]);

    await client.deleteSample(childId);
    await expect(client.getSample(childId)).resolves.toBeNull();
  });

  it("round-trips telemetry and a consent gate through the client", async () => {
    const childId = 740_002;
    await expect(
      client.recordUsageEvent({ childId, eventType: "tts_requested", provider: "browser" }),
    ).resolves.toEqual({ ok: false, reason: "consent_required" });

    await expect(
      client.recordSystemEvent({
        component: "voice_service",
        eventType: "request_completed",
        provider: "server",
      }),
    ).resolves.toBeUndefined();
  });

  it("round-trips a pronunciation override through the client", async () => {
    const childId = 740_003;
    const term = `client-term-${childId}`;

    const created = await client.upsertPronunciationOverride({
      childId,
      term,
      spoken: "client form",
      source: "caregiver",
    });

    const listed = await client.listPronunciationOverrides(childId);
    expect(listed.some((row) => row.id === created.id)).toBe(true);

    await expect(client.deletePronunciationOverride(created.id, childId)).resolves.toBe(true);
    await expect(client.deletePronunciationOverride(created.id, childId)).resolves.toBe(false);
  });
});
