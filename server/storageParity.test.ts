import { describe, expect, it } from "vitest";
import { randomUUID } from "crypto";
import { and, eq } from "drizzle-orm";
import { outboxEvents } from "@shared/schema";
import { db as pgDb } from "./db";
import { DatabaseStorage, MemoryStorage } from "./storage";
import type { IStorage } from "./storage";
import { FIXED_FORM_ITEM_COUNT } from "@shared/assessment/fixedForm";

function uniqueLabel(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function seedUserChild(storage: IStorage, prefix: string) {
  const user = await storage.createUser({
    email: `${prefix}@example.com`,
    passwordHash: "hash",
    name: prefix,
    role: "caregiver",
  });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: `${prefix}-child`,
    avatar: "child.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: {
      sound: true,
      vibration: true,
      visualFeedback: true,
    },
  });
  return { user, child };
}

const describeIfDb = process.env.DATABASE_URL ? describe : describe.skip;

if (process.env.CI === "true" && !process.env.DATABASE_URL) {
  describe("storage parity (DB ↔ Memory)", () => {
    it("requires DATABASE_URL in CI", () => {
      expect(process.env.DATABASE_URL).toBeTruthy();
    });
  });
}

describeIfDb("storage parity (DB ↔ Memory)", () => {
  it("keeps auth/children shape aligned", async () => {
    const db = new DatabaseStorage();
    const mem = new MemoryStorage();
    const label = uniqueLabel("parity-auth");

    const [{ user: dbUser, child: dbChild }, { user: memUser, child: memChild }] = await Promise.all([
      seedUserChild(db, `${label}-db`),
      seedUserChild(mem, `${label}-mem`),
    ]);

    const dbByEmail = await db.getUserByEmail(dbUser.email);
    const memByEmail = await mem.getUserByEmail(memUser.email);
    expect(dbByEmail?.email).toBe(dbUser.email);
    expect(memByEmail?.email).toBe(memUser.email);
    expect(dbByEmail?.role).toBe(memByEmail?.role);

    const dbChildren = await db.getChildProfilesByUserId(dbUser.id);
    const memChildren = await mem.getChildProfilesByUserId(memUser.id);
    expect(dbChildren).toHaveLength(1);
    expect(memChildren).toHaveLength(1);
    expect(dbChildren[0].name).toBe(dbChild.name);
    expect(memChildren[0].name).toBe(memChild.name);
    expect(dbChildren[0].theme).toBe(memChildren[0].theme);
  });

  it("keeps tablet ingest + dedupe aligned", async () => {
    const db = new DatabaseStorage();
    const mem = new MemoryStorage();
    const label = uniqueLabel("parity-tablet");
    const [{ child: dbChild }, { child: memChild }] = await Promise.all([
      seedUserChild(db, `${label}-db`),
      seedUserChild(mem, `${label}-mem`),
    ]);

    const clientEventId = randomUUID();
    const event = {
      clientEventId,
      eventType: "communication_tap" as const,
      payload: {
        boardId: "feelings",
        tileId: "happy",
        text: "I feel happy",
        kind: "phrase",
      },
      occurredAt: new Date("2026-07-22T21:00:00.000Z"),
    };

    const dbFirst = await db.ingestTabletEvents(dbChild.id, [{ ...event, childId: dbChild.id }]);
    const dbSecond = await db.ingestTabletEvents(dbChild.id, [{ ...event, childId: dbChild.id }]);
    const memFirst = await mem.ingestTabletEvents(memChild.id, [{ ...event, childId: memChild.id }]);
    const memSecond = await mem.ingestTabletEvents(memChild.id, [{ ...event, childId: memChild.id }]);

    expect(dbFirst).toEqual(memFirst);
    expect(dbSecond).toEqual(memSecond);
    expect(dbFirst.accepted).toBe(1);
    expect(dbSecond.deduped).toBe(1);

    const dbList = await db.listTabletEvents(dbChild.id, { limit: 10 });
    const memList = await mem.listTabletEvents(memChild.id, { limit: 10 });
    expect(dbList).toHaveLength(memList.length);
    expect(dbList[0]?.eventType).toBe(memList[0]?.eventType);
    expect(dbList[0]?.clientEventId).toBe(memList[0]?.clientEventId);
  });

  it("keeps behavior event + outbox type aligned", async () => {
    const db = new DatabaseStorage();
    const mem = new MemoryStorage();
    const label = uniqueLabel("parity-abc");
    const [{ child: dbChild }, { child: memChild }] = await Promise.all([
      seedUserChild(db, `${label}-db`),
      seedUserChild(mem, `${label}-mem`),
    ]);

    const occurredAt = new Date("2026-07-22T20:00:00.000Z");
    const base = {
      antecedent: "Transition",
      behavior: "Crying",
      consequence: "Break",
      severity: "medium" as const,
      contextTags: ["car"],
      occurredAt,
    };

    const dbRow = await db.createBehaviorEvent({ ...base, childId: dbChild.id });
    const memRow = await mem.createBehaviorEvent({ ...base, childId: memChild.id });

    expect(dbRow.antecedent).toBe(memRow.antecedent);
    expect(dbRow.behavior).toBe(memRow.behavior);
    expect(dbRow.severity).toBe(memRow.severity);

    const dbListed = await db.listBehaviorEvents(dbChild.id, { limit: 5 });
    const memListed = await mem.listBehaviorEvents(memChild.id, { limit: 5 });
    expect(dbListed).toHaveLength(1);
    expect(memListed).toHaveLength(1);
    expect(dbListed[0].behavior).toBe(memListed[0].behavior);

    // The Postgres database is shared with every other test file in the run, so read this event's
    // own outbox row (aggregate = the behavior event) instead of claiming the oldest unpublished
    // rows, which belong to whichever test wrote first. MemoryStorage is private to this test.
    const dbBeh = await pgDb!
      .select()
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.aggregateType, "behavior_event"),
          eq(outboxEvents.aggregateId, String(dbRow.id)),
          eq(outboxEvents.eventType, "behavior_event.created.v1"),
        ),
      );
    const memOutbox = await mem.claimUnpublishedOutboxEvents({ limit: 20, maxAttempts: 100 });
    const memBeh = memOutbox.filter(
      (r) => r.eventType === "behavior_event.created.v1" && r.aggregateId === String(memRow.id),
    );
    expect(dbBeh).toHaveLength(1);
    expect(memBeh).toHaveLength(1);
    const dbPayload = dbBeh[0].payload as { payload?: { observedBehavior?: string } };
    const memPayload = memBeh[0].payload as { payload?: { observedBehavior?: string } };
    expect(dbPayload.payload?.observedBehavior).toBe("Crying");
    expect(memPayload.payload?.observedBehavior).toBe("Crying");
  });

  it("keeps the oldest waiting outbox row aligned (OBS-1 §2.2)", async () => {
    const db = new DatabaseStorage();
    const mem = new MemoryStorage();
    // Older than anything another test file writes to the shared database, so it is the oldest there too.
    const backdated = new Date("2016-01-01T00:00:00.000Z");
    const eventId = randomUUID();
    const row = { eventId, aggregateType: "parity", aggregateId: uniqueLabel("oldest"), eventType: "parity.oldest.v1", payload: { eventId } };
    await db.insertOutboxEvent(row);
    await mem.insertOutboxEvent(row);
    await pgDb!.update(outboxEvents).set({ createdAt: backdated }).where(eq(outboxEvents.eventId, eventId));
    mem.outboxEventsList.find((r) => r.eventId === eventId)!.createdAt = backdated;

    try {
      expect(await db.oldestPendingOutboxCreatedAt(100)).toEqual(backdated);
      expect(await mem.oldestPendingOutboxCreatedAt(100)).toEqual(backdated);
      // A row past its attempts is stuck, not waiting: it is counted by countStuckOutboxEvents instead.
      expect(await mem.oldestPendingOutboxCreatedAt(0)).toBeNull();
    } finally {
      await pgDb!.update(outboxEvents).set({ publishedAt: new Date() }).where(eq(outboxEvents.eventId, eventId));
    }
  });

  it("keeps behavior event list ordering aligned (occurredAt DESC, id DESC)", async () => {
    const db = new DatabaseStorage();
    const mem = new MemoryStorage();
    const label = uniqueLabel("parity-abc-order");
    const [{ child: dbChild }, { child: memChild }] = await Promise.all([
      seedUserChild(db, `${label}-db`),
      seedUserChild(mem, `${label}-mem`),
    ]);

    const shared = new Date("2026-07-15T10:00:00.000Z");
    const specs = [
      { antecedent: "A1", behavior: "Oldest", consequence: "C", occurredAt: new Date("2026-07-10T10:00:00.000Z") },
      { antecedent: "A2", behavior: "SharedB", consequence: "C", occurredAt: shared },
      { antecedent: "A3", behavior: "SharedA", consequence: "C", occurredAt: shared },
      { antecedent: "A4", behavior: "Newest", consequence: "C", occurredAt: new Date("2026-07-20T10:00:00.000Z") },
    ];

    for (const spec of specs) {
      await db.createBehaviorEvent({
        ...spec,
        childId: dbChild.id,
        severity: "medium",
        contextTags: [],
      });
      await mem.createBehaviorEvent({
        ...spec,
        childId: memChild.id,
        severity: "medium",
        contextTags: [],
      });
    }

    const dbListed = await db.listBehaviorEvents(dbChild.id, { limit: 10 });
    const memListed = await mem.listBehaviorEvents(memChild.id, { limit: 10 });
    expect(dbListed.map((e) => e.behavior)).toEqual(["Newest", "SharedA", "SharedB", "Oldest"]);
    expect(memListed.map((e) => e.behavior)).toEqual(dbListed.map((e) => e.behavior));
  });

  it("keeps care-plan append + intervention completion aligned", async () => {
    const db = new DatabaseStorage();
    const mem = new MemoryStorage();
    const label = uniqueLabel("parity-care");
    const [{ child: dbChild }, { child: memChild }] = await Promise.all([
      seedUserChild(db, `${label}-db`),
      seedUserChild(mem, `${label}-mem`),
    ]);

    const patchItems = [
      {
        goalText: "Practice transition visuals before car rides",
        interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
        sourcePatternId: "A_B_ESCAPE_LOOP",
        sourceRuleId: "A_B_ESCAPE_LOOP→PRE_TRANSITION_VISUAL_SCHEDULE",
        reviewDate: new Date("2026-08-01T00:00:00.000Z"),
        status: "active" as const,
        source: "rule_engine" as const,
        goalTextVersion: "1.0.0" as const,
      },
    ];

    const dbItems = await db.appendCarePlanItems(dbChild.id, patchItems);
    const memItems = await mem.appendCarePlanItems(memChild.id, patchItems);
    expect(dbItems).toHaveLength(1);
    expect(memItems).toHaveLength(1);
    expect(dbItems[0].goalText).toBe(memItems[0].goalText);

    const completedAt = new Date("2026-07-22T22:00:00.000Z");
    await db.recordInterventionCompletion(dbChild.id, {
      interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
      completedAt,
      source: "manual",
    });
    await mem.recordInterventionCompletion(memChild.id, {
      interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
      completedAt,
      source: "manual",
    });

    const dbLast = await db.getLastCompletionsByChild(dbChild.id);
    const memLast = await mem.getLastCompletionsByChild(memChild.id);
    expect(Object.keys(dbLast).sort()).toEqual(Object.keys(memLast).sort());
    expect(dbLast.PRE_TRANSITION_VISUAL_SCHEDULE.toISOString()).toBe(
      memLast.PRE_TRANSITION_VISUAL_SCHEDULE.toISOString(),
    );
  });

  it("keeps skill assessment + item bank aligned", async () => {
    const db = new DatabaseStorage();
    const mem = new MemoryStorage();
    const label = uniqueLabel("parity-assessment");
    const [{ child: dbChild }, { child: memChild }] = await Promise.all([
      seedUserChild(db, `${label}-db`),
      seedUserChild(mem, `${label}-mem`),
    ]);

    const payload = {
      domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
      supportLevel: 2,
      recommendedComplexity: 2,
    };
    const dbAssessment = await db.createSkillAssessment({ ...payload, childId: dbChild.id });
    const memAssessment = await mem.createSkillAssessment({ ...payload, childId: memChild.id });
    expect(dbAssessment.supportLevel).toBe(memAssessment.supportLevel);

    const dbLatest = await db.getLatestSkillAssessment(dbChild.id);
    const memLatest = await mem.getLatestSkillAssessment(memChild.id);
    expect(dbLatest?.childId).toBe(dbChild.id);
    expect(memLatest?.childId).toBe(memChild.id);

    const dbBank = await db.listItemBank();
    const memBank = await mem.listItemBank();
    // Memory mirrors the fixed-form catalog (ensureItemBank); DB may also include legacy 3PL seeds.
    expect(memBank).toHaveLength(FIXED_FORM_ITEM_COUNT);
    expect(dbBank.length).toBeGreaterThanOrEqual(FIXED_FORM_ITEM_COUNT);
    const memCodes = new Set(memBank.map((r) => r.itemCode).filter(Boolean));
    expect(memCodes.size).toBe(FIXED_FORM_ITEM_COUNT);
    for (const code of memCodes) {
      expect(dbBank.some((r) => r.itemCode === code)).toBe(true);
    }
  });

  it("keeps lap theme preference override + version aligned", async () => {
    const db = new DatabaseStorage();
    const mem = new MemoryStorage();
    const label = uniqueLabel("parity-theme");
    const [{ user: dbUser, child: dbChild }, { user: memUser, child: memChild }] =
      await Promise.all([
        seedUserChild(db, `${label}-db`),
        seedUserChild(mem, `${label}-mem`),
      ]);

    expect(await db.getLapThemePreference(dbChild.id)).toBeNull();
    expect(await mem.getLapThemePreference(memChild.id)).toBeNull();

    const dbPut = await db.putLapThemePreference({
      childId: dbChild.id,
      override: "dino_dig",
      expectedVersion: 0,
      actorUserId: dbUser.id,
      actorRole: "caregiver",
    });
    const memPut = await mem.putLapThemePreference({
      childId: memChild.id,
      override: "dino_dig",
      expectedVersion: 0,
      actorUserId: memUser.id,
      actorRole: "caregiver",
    });
    expect(dbPut).toEqual(memPut);
    expect(dbPut).toEqual({ ok: true, version: 1, changed: true });

    expect(await db.getLapThemePreference(dbChild.id)).toEqual({
      override: "dino_dig",
      version: 1,
    });
    expect(await mem.getLapThemePreference(memChild.id)).toEqual({
      override: "dino_dig",
      version: 1,
    });
    expect(await db.countLapThemePrefAudit(dbChild.id)).toBe(
      await mem.countLapThemePrefAudit(memChild.id),
    );
  });

  it("keeps pronunciation overrides aligned: seeds, child scoping, case-insensitive upsert, scoped delete (AUX-57)", async () => {
    const db = new DatabaseStorage();
    const mem = new MemoryStorage();
    const label = uniqueLabel("parity-pron");
    const [{ child: dbChild }, { child: memChild }, { child: dbOther }, { child: memOther }] = await Promise.all([
      seedUserChild(db, `${label}-db`),
      seedUserChild(mem, `${label}-mem`),
      seedUserChild(db, `${label}-db-other`),
      seedUserChild(mem, `${label}-mem-other`),
    ]);
    const seeds = [{ term: `Seed-${label}`, spoken: "seed spoken", category: "medical" as const }];
    const term = `term-${label}`.toLowerCase();
    const shape = (rows: { term: string; spoken: string; category: string; verified: boolean; source: string }[]) =>
      rows.map(({ term: t, spoken, category, verified, source }) => ({ term: t, spoken, category, verified, source }));
    type Pair = [IStorage, number, number];

    const run = async ([storage, childId, otherId]: Pair) => {
      await storage.ensurePronunciationSeeds(seeds);
      const inserted = await storage.upsertPronunciationOverride({
        childId, term, spoken: "first", category: "name", verified: true, source: "caregiver",
      });
      // Same child, same term: updates the row rather than adding one.
      const updated = await storage.upsertPronunciationOverride({
        childId, term, spoken: "second", category: "name", verified: false, source: "g2p_cache",
      });
      const ownRows = (await storage.listPronunciationOverrides(childId)).filter((r) => r.childId === childId);
      const globalHasNoChildRows = (await storage.listPronunciationOverrides(null)).every((r) => r.childId == null);
      const otherSees = (await storage.listPronunciationOverrides(otherId)).some((r) => r.term === term);
      const deletedByOther = await storage.deletePronunciationOverride(inserted.id!, otherId);
      const deletedByOwner = await storage.deletePronunciationOverride(inserted.id!, childId);
      const deletedAgain = await storage.deletePronunciationOverride(inserted.id!, childId);
      return {
        sameId: updated.id === inserted.id,
        updated: shape([updated]),
        own: shape(ownRows),
        globalHasNoChildRows,
        otherSees,
        deleted: [deletedByOther, deletedByOwner, deletedAgain],
        afterDelete: (await storage.listPronunciationOverrides(childId)).filter((r) => r.childId === childId).length,
      };
    };

    const [dbResult, memResult] = await Promise.all([
      run([db, dbChild.id, dbOther.id]),
      run([mem, memChild.id, memOther.id]),
    ]);

    expect(dbResult).toEqual(memResult);
    expect(memResult).toEqual({
      sameId: true,
      updated: [{ term, spoken: "second", category: "name", verified: false, source: "g2p_cache" }],
      own: [{ term, spoken: "second", category: "name", verified: false, source: "g2p_cache" }],
      globalHasNoChildRows: true,
      otherSees: false,
      deleted: [false, true, false],
      afterDelete: 0,
    });
    // Memory seeds a fresh store; Postgres keeps whatever seed rows exist and adds none twice.
    expect((await mem.listPronunciationOverrides(null)).map((r) => r.term)).toEqual([seeds[0].term.toLowerCase()]);
  });

  it("keeps server-only voice enrollment ids aligned: upsert, child scoping, format check, clear (VERIFY-2)", async () => {
    const db = new DatabaseStorage();
    const mem = new MemoryStorage();
    const label = uniqueLabel("parity-voice-enroll");
    const [{ child: dbChild }, { child: memChild }, { child: dbOther }, { child: memOther }] = await Promise.all([
      seedUserChild(db, `${label}-db`),
      seedUserChild(mem, `${label}-mem`),
      seedUserChild(db, `${label}-db-other`),
      seedUserChild(mem, `${label}-mem-other`),
    ]);
    const first = "a".repeat(64);
    const second = "b".repeat(64);
    type Pair = [IStorage, number, number];

    const run = async ([storage, childId, otherId]: Pair) => {
      const before = await storage.getVoiceEnrollmentId(childId);
      await storage.setVoiceEnrollmentId(childId, first);
      await storage.setVoiceEnrollmentId(childId, second); // re-enrolling replaces the id
      const afterUpsert = await storage.getVoiceEnrollmentId(childId);
      const otherSees = await storage.getVoiceEnrollmentId(otherId);
      const rejected = await storage.setVoiceEnrollmentId(childId, "../../etc/passwd").then(() => false, () => true);
      const afterRejected = await storage.getVoiceEnrollmentId(childId);
      await storage.clearVoiceEnrollmentId(otherId); // clearing another child leaves this one
      const afterOtherClear = await storage.getVoiceEnrollmentId(childId);
      await storage.clearVoiceEnrollmentId(childId);
      return { before, afterUpsert, otherSees, rejected, afterRejected, afterOtherClear, afterClear: await storage.getVoiceEnrollmentId(childId) };
    };

    const [dbResult, memResult] = await Promise.all([
      run([db, dbChild.id, dbOther.id]),
      run([mem, memChild.id, memOther.id]),
    ]);

    expect(dbResult).toEqual(memResult);
    expect(memResult).toEqual({
      before: null,
      afterUpsert: second,
      otherSees: null,
      rejected: true,
      afterRejected: second,
      afterOtherClear: second,
      afterClear: null,
    });
  });

  it("keeps voice usage and system events aligned: defaults, newest-first order, summary (AUX-57)", async () => {
    const db = new DatabaseStorage();
    const mem = new MemoryStorage();
    const label = uniqueLabel("parity-voice");
    const [{ child: dbChild }, { child: memChild }] = await Promise.all([
      seedUserChild(db, `${label}-db`),
      seedUserChild(mem, `${label}-mem`),
    ]);
    const fields = (row: object) => {
      const { id: _id, createdAt: _createdAt, childId: _childId, ...rest } = row as Record<string, unknown>;
      return rest;
    };

    const run = async (storage: IStorage, childId: number) => {
      // Sequential, so newest-first order is defined by insert order.
      await storage.createVoiceUsageEvent({ childId, eventType: "voice_sample_enrolled", provider: "server" });
      await storage.createVoiceUsageEvent({
        childId, eventType: "fallback_used", provider: "browser", uiActionId: "aacSpeakButton", latencyMs: 900, failureCode: "speak_failed",
      });
      const system = await storage.createVoiceSystemEvent({ component: "monolith", eventType: "tts_failed", statusCode: 503 });
      // lastEventAt is the wall-clock time of the last insert, so it differs between the stores.
      const { lastEventAt, ...summary } = await storage.getVoiceUsageSummary(childId, true);
      return {
        listed: (await storage.listVoiceUsageEvents(childId)).map(fields),
        summary,
        lastEventAtSet: lastEventAt instanceof Date,
        system: fields(system),
      };
    };

    const [dbResult, memResult] = await Promise.all([run(db, dbChild.id), run(mem, memChild.id)]);

    expect(dbResult).toEqual(memResult);
    expect(memResult.lastEventAtSet).toBe(true);
    expect(memResult.listed.map((r) => r.eventType)).toEqual(["fallback_used", "voice_sample_enrolled"]);
    expect(memResult.listed[1]).toMatchObject({ privacyClass: "behavioral", uiActionId: null, latencyMs: null, failureCode: null });
    expect(memResult.system).toMatchObject({ privacyClass: "system", provider: "unknown", latencyMs: null, failureCode: null });
  });
});
