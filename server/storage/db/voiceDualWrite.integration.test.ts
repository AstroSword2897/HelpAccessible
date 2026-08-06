/** Database integration coverage for the ADR 003 transactional write paths. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  childProfiles,
  pronunciationOverrides,
  users,
  voiceSystemEvents,
  voiceUsageEvents,
} from "@shared/schema";
import {
  voiceEnrollments,
  voicePronunciationOverrides,
  voiceSystemEventsShadow,
  voiceUsageEventsShadow,
} from "@shared/voiceSchema";

const hasDatabase = Boolean(process.env.DATABASE_URL?.trim());
const describeWithDatabase = hasDatabase ? describe : describe.skip;

describeWithDatabase("voice database dual-write integration", () => {
  let database: NonNullable<typeof import("../../db").db>;
  let pool: NonNullable<typeof import("../../db").pool>;
  const previousFlag = process.env.VOICE_SCHEMA_DUAL_WRITE;

  beforeAll(async () => {
    process.env.VOICE_SCHEMA_DUAL_WRITE = "true";
    const databaseModule = await import("../../db");
    if (!databaseModule.db || !databaseModule.pool) throw new Error("database unavailable");
    database = databaseModule.db;
    pool = databaseModule.pool;

    const result = await database.execute(sql`SELECT to_regclass('voice.enrollments') AS reg`);
    const row =
      (result as unknown as { rows?: Array<{ reg: string | null }> }).rows?.[0] ??
      (result as unknown as Array<{ reg: string | null }>)[0];
    if (!row?.reg) throw new Error("voice schema missing; apply migration 040");
  });

  afterAll(async () => {
    if (previousFlag === undefined) delete process.env.VOICE_SCHEMA_DUAL_WRITE;
    else process.env.VOICE_SCHEMA_DUAL_WRITE = previousFlag;
    await pool?.end();
  });

  it("writes usage and system events with identical IDs", async () => {
    const { createVoiceSystemEvent, createVoiceUsageEvent } = await import("./voice");
    const childId = 810_001;
    const usage = await createVoiceUsageEvent({
      childId,
      eventType: "tts_succeeded",
      provider: "server",
      latencyMs: 241,
    });
    const system = await createVoiceSystemEvent({
      component: "node_proxy",
      eventType: "request_completed",
      provider: "server",
      latencyMs: 241,
      statusCode: 200,
    });

    const [usageShadow] = await database
      .select()
      .from(voiceUsageEventsShadow)
      .where(eq(voiceUsageEventsShadow.id, usage.id));
    const [systemShadow] = await database
      .select()
      .from(voiceSystemEventsShadow)
      .where(eq(voiceSystemEventsShadow.id, system.id));
    expect(usageShadow).toMatchObject({ id: usage.id, childId, latencyMs: 241 });
    expect(systemShadow).toMatchObject({ id: system.id, statusCode: 200 });

    await database.delete(voiceUsageEventsShadow).where(eq(voiceUsageEventsShadow.id, usage.id));
    await database.delete(voiceUsageEvents).where(eq(voiceUsageEvents.id, usage.id));
    await database.delete(voiceSystemEventsShadow).where(eq(voiceSystemEventsShadow.id, system.id));
    await database.delete(voiceSystemEvents).where(eq(voiceSystemEvents.id, system.id));
  });

  it("rolls back a public event when the shadow insert fails", async () => {
    const { createVoiceUsageEvent } = await import("./voice");
    const blockedId = 910_001;
    await database.insert(voiceUsageEventsShadow).values({
      id: blockedId,
      childId: 1,
      eventType: "tts_requested",
      provider: "server",
    });

    await expect(
      createVoiceUsageEvent({
        id: blockedId,
        childId: 2,
        eventType: "tts_requested",
        provider: "server",
      }),
    ).rejects.toThrow();
    const publicRows = await database
      .select()
      .from(voiceUsageEvents)
      .where(eq(voiceUsageEvents.id, blockedId));
    expect(publicRows).toHaveLength(0);
    await database.delete(voiceUsageEventsShadow).where(eq(voiceUsageEventsShadow.id, blockedId));
  });

  it("creates and updates normalized enrollment metadata", async () => {
    const { createChildProfile, updateChildProfile } = await import("./children");
    const stamp = Date.now();
    const [user] = await database.insert(users).values({
      email: `voice-enrollment-${stamp}@example.invalid`,
      passwordHash: "integration-only",
      name: "Voice Integration",
      role: "caregiver",
    }).returning();
    const profile = await createChildProfile({
      userId: user.id,
      name: "Voice Child",
      communicationBoard: {
        icons: {},
        voice: { caregiverConsentAt: "2026-08-05T18:30:00.000Z", ttsMode: "browser" },
      },
    });

    await updateChildProfile(profile.id, {
      communicationBoard: {
        icons: {},
        voice: {
          caregiverConsentAt: "2026-08-05T18:30:00.000Z",
          enrollmentStatus: "uploaded",
          enrollmentId: "integration-enrollment",
          enrollmentClipCount: 3,
          referenceAudioUrl: "/api/voice/sample",
          ttsMode: "server",
          defaultTone: "warm",
        },
      },
    });
    const [shadow] = await database
      .select()
      .from(voiceEnrollments)
      .where(eq(voiceEnrollments.childId, profile.id));
    expect(shadow).toMatchObject({
      enrollmentStatus: "uploaded",
      enrollmentClipCount: 3,
      ttsMode: "server",
      defaultTone: "warm",
    });

    await database.delete(voiceEnrollments).where(eq(voiceEnrollments.childId, profile.id));
    await database.delete(childProfiles).where(eq(childProfiles.id, profile.id));
    await database.delete(users).where(eq(users.id, user.id));
  });

  it("mirrors pronunciation create, update, and delete", async () => {
    const { deletePronunciationOverride, upsertPronunciationOverride } = await import("../../pronunciation/store");
    const { createChildProfile } = await import("./children");
    const stamp = Date.now();
    const [user] = await database.insert(users).values({
      email: `voice-pronunciation-${stamp}@example.invalid`,
      passwordHash: "integration-only",
      name: "Pronunciation Integration",
      role: "caregiver",
    }).returning();
    const profile = await createChildProfile({ userId: user.id, name: "Pronunciation Child" });
    const created = await upsertPronunciationOverride({
      childId: profile.id,
      term: `integration-${stamp}`,
      spoken: "first form",
      category: "general",
      source: "caregiver",
    });
    const updated = await upsertPronunciationOverride({
      childId: profile.id,
      term: created.term,
      spoken: "second form",
      category: "name",
      source: "caregiver",
    });
    const [shadow] = await database
      .select()
      .from(voicePronunciationOverrides)
      .where(eq(voicePronunciationOverrides.id, created.id));
    expect(updated.spoken).toBe("second form");
    expect(shadow).toMatchObject({ spoken: "second form", category: "name" });

    await expect(deletePronunciationOverride(created.id, profile.id)).resolves.toBe(true);
    const [publicAfterDelete, shadowAfterDelete] = await Promise.all([
      database.select().from(pronunciationOverrides).where(eq(pronunciationOverrides.id, created.id)),
      database.select().from(voicePronunciationOverrides).where(eq(voicePronunciationOverrides.id, created.id)),
    ]);
    expect(publicAfterDelete).toHaveLength(0);
    expect(shadowAfterDelete).toHaveLength(0);
    await database.delete(childProfiles).where(eq(childProfiles.id, profile.id));
    await database.delete(users).where(eq(users.id, user.id));
  });
});
