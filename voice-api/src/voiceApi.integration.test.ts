/** Integration coverage for voice-api's own read/write path against the voice schema. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { rmSync } from "fs";
import { join } from "path";
import { eq } from "drizzle-orm";
import { voiceEnrollments } from "@shared/voiceSchema";

const hasVoiceDatabase = Boolean(process.env.VOICE_API_DATABASE_URL?.trim());
const describeWithDatabase = hasVoiceDatabase ? describe : describe.skip;
const OBJECT_STORE_ROOT = join(process.cwd(), "uploads", "object-store");

describeWithDatabase("voice-api database integration", () => {
  let database: NonNullable<typeof import("./db").voiceDb>;
  let pool: NonNullable<typeof import("./db").voicePool>;

  beforeAll(async () => {
    const dbModule = await import("./db");
    if (!dbModule.voiceDb || !dbModule.voicePool) throw new Error("voice database unavailable");
    database = dbModule.voiceDb;
    pool = dbModule.voicePool;
  });

  afterAll(async () => {
    await pool?.end();
  });

  afterEach(() => {
    rmSync(OBJECT_STORE_ROOT, { recursive: true, force: true });
  });

  it("stores, reads, and deletes a voice sample, keeping enrollments.reference_object_key in sync", async () => {
    const { deleteVoiceSample, getVoiceSample, storeVoiceSample } = await import("./samples");
    const childId = 720_001;
    const buffer = Buffer.from("voice-api-sample-audio");

    await storeVoiceSample(childId, buffer, "audio/webm");
    const loaded = await getVoiceSample(childId);
    expect(loaded?.buffer.equals(buffer)).toBe(true);

    const [row] = await database
      .select()
      .from(voiceEnrollments)
      .where(eq(voiceEnrollments.childId, childId));
    expect(row?.referenceObjectKey).toBe(`voice/voice-samples/${childId}.webm`);

    await deleteVoiceSample(childId);
    await expect(getVoiceSample(childId)).resolves.toBeUndefined();
    const [afterDelete] = await database
      .select()
      .from(voiceEnrollments)
      .where(eq(voiceEnrollments.childId, childId));
    expect(afterDelete?.referenceObjectKey).toBeNull();
  });

  it("gates behavioral telemetry on caregiver consent recorded in voice.enrollments", async () => {
    const { recordUsageEvent } = await import("./telemetry");
    const childId = 720_002;

    const beforeConsent = await recordUsageEvent({
      childId,
      eventType: "tts_requested",
      provider: "browser",
    });
    expect(beforeConsent).toEqual({ ok: false, reason: "consent_required" });

    await database.insert(voiceEnrollments).values({
      childId,
      caregiverConsentAt: new Date(),
    });

    const afterConsent = await recordUsageEvent({
      childId,
      eventType: "tts_requested",
      provider: "browser",
    });
    expect(afterConsent).toEqual({ ok: true });

    await database.delete(voiceEnrollments).where(eq(voiceEnrollments.childId, childId));
  });

  it("records system events without a consent check", async () => {
    const { recordSystemEvent } = await import("./telemetry");
    await expect(
      recordSystemEvent({
        component: "voice_service",
        eventType: "request_completed",
        provider: "server",
        latencyMs: 120,
        statusCode: 200,
      }),
    ).resolves.toBeUndefined();
  });

  it("creates, updates, lists, and deletes pronunciation overrides", async () => {
    const { deletePronunciationOverride, listPronunciationOverrides, upsertPronunciationOverride } =
      await import("./pronunciation");
    const childId = 720_003;
    const term = `voice-api-term-${childId}`;

    const created = await upsertPronunciationOverride({
      childId,
      term,
      spoken: "first form",
      source: "caregiver",
    });
    expect(created.spoken).toBe("first form");

    const updated = await upsertPronunciationOverride({
      childId,
      term,
      spoken: "second form",
      source: "caregiver",
    });
    expect(updated.id).toBe(created.id);
    expect(updated.spoken).toBe("second form");

    const listed = await listPronunciationOverrides(childId);
    expect(listed.some((row) => row.id === created.id && row.spoken === "second form")).toBe(true);

    await expect(deletePronunciationOverride(created.id, childId)).resolves.toBe(true);
    await expect(deletePronunciationOverride(created.id, childId)).resolves.toBe(false);
  });
});
