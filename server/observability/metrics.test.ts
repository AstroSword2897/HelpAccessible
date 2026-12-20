import { DrizzleQueryError } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../storage";
import { startOutboxRelay } from "../events/outboxRelay";
import { randomUUID } from "crypto";
import type { AuxelEvent } from "@shared/events/schemas";
import {
  isAdaptiveSnapshotConflictError,
  recordAdaptiveSnapshotConflict,
  recordAdaptiveEventInsert,
  recordAdaptiveSnapshotWrite,
  recordSessionLogCreate,
  recordVoiceTtsFailure,
  recordVoiceTtsFallback,
  recordAuthDualWriteAttempt,
  recordAuthVerifyViaService,
  recordInstructionalDecisionMetrics,
  recordInstructionalReviewOpen,
  recordInstructionalPilotHaltActive,
  recordInstructionalAdverseLandscapeFlip,
  recordBehaviorPipelineRun,
  recordBehaviorPipelineError,
  recordBehaviorPipelineDuration,
  recordBehaviorPipelineCacheHit,
  recordBehaviorPipelineCacheMiss,
  recordBehaviorEventsTruncated,
  recordBehaviorAbcCreated,
  recordBehaviorInterventionCompleted,
  recordBehaviorApplyDuplicate,
  recordBehaviorApplyTotal,
  recordCrisisEvalTruncatedInput,
  recordBehaviorCacheRedisUnavailable,
  setOutboxStuckCount,
  setOutboxQueueDepth,
  setRedisPublisherUp,
} from "./metrics";

function sampleEnvelope(): AuxelEvent {
  return {
    type: "behavior_event.created.v1",
    eventId: randomUUID(),
    occurredAt: "2026-07-22T20:00:00.000Z",
    childId: 1,
    payload: {
      behaviorEventId: 1,
      severity: "low",
      antecedent: "a",
      observedBehavior: "b",
      consequence: "c",
    },
  };
}

describe("observability metrics helpers", () => {
  it("detects postgres unique_violation code", () => {
    expect(isAdaptiveSnapshotConflictError({ code: "23505", message: "duplicate key" })).toBe(true);
  });

  it("detects duplicate messages", () => {
    expect(isAdaptiveSnapshotConflictError(new Error("duplicate sequence for child"))).toBe(true);
  });

  // drizzle 0.44+ wraps driver errors and puts the SQL in the message: decide by the Postgres code, never by words in
  // the SQL (an insert with ON CONFLICT that fails for another reason is not a conflict).
  it("detects a unique violation wrapped by drizzle", () => {
    const wrapped = new DrizzleQueryError("insert into adaptive_snapshots ...", [], Object.assign(new Error("dup"), { code: "23505" }));
    expect(isAdaptiveSnapshotConflictError(wrapped)).toBe(true);
  });

  it("does not call another database failure a conflict because its SQL says ON CONFLICT", () => {
    const sqlText = "insert into adaptive_snapshots (...) values ($1) on conflict do nothing";
    const lostConnection = new DrizzleQueryError(sqlText, [], Object.assign(new Error("connection terminated"), { code: "08006" }));
    const outOfRange = new DrizzleQueryError(sqlText, [], Object.assign(new Error("integer out of range"), { code: "22003" }));
    expect(isAdaptiveSnapshotConflictError(lostConnection)).toBe(false);
    expect(isAdaptiveSnapshotConflictError(outOfRange)).toBe(false);
  });

  it("no-ops when recording without SDK", () => {
    expect(() => {
      recordAdaptiveSnapshotConflict();
      recordAdaptiveEventInsert();
      recordAdaptiveSnapshotWrite();
      recordSessionLogCreate(true);
      recordSessionLogCreate(false);
      recordVoiceTtsFailure("browser_tts_failed");
      recordVoiceTtsFallback();
      recordAuthDualWriteAttempt({
        table: "users",
        operation: "insert",
        status: "success",
      });
      recordAuthVerifyViaService({ result: "success", durationMs: 12 });
      setOutboxStuckCount(3);
      setOutboxQueueDepth(7);
      setRedisPublisherUp(true);
      setRedisPublisherUp(false);
      recordInstructionalDecisionMetrics({ reason: "pilot_disabled", applied: false });
      recordInstructionalReviewOpen();
      recordInstructionalPilotHaltActive();
      recordInstructionalAdverseLandscapeFlip();
      recordBehaviorPipelineRun();
      recordBehaviorPipelineError();
      recordBehaviorPipelineDuration(12);
      recordBehaviorPipelineCacheHit();
      recordBehaviorPipelineCacheMiss();
      recordBehaviorEventsTruncated();
      recordBehaviorAbcCreated("high");
      recordBehaviorInterventionCompleted();
      recordBehaviorApplyDuplicate();
      recordBehaviorApplyTotal();
      recordCrisisEvalTruncatedInput();
      recordBehaviorCacheRedisUnavailable();
    }).not.toThrow();
  });

  it("defines Phase 0 and Phase 4 instructional metric names", async () => {
    const src = await import("node:fs").then((fs) => fs.readFileSync("server/observability/metrics.ts", "utf8"));
    for (const name of [
      "instructional.decision_committed",
      "instructional.safety_critical_applied",
      "instructional.safety_critical_halt_active",
      "instructional.talk_invariant_reject",
      "instructional.choice_floor_reject",
      "instructional.review_open",
      "instructional.pilot_halt_active",
      "instructional.adverse_landscape_flip",
      "auth.verify_via_service_total",
      "auth.verify_via_service_duration_seconds",
      "behavior.pipeline.runs",
      "behavior.pipeline.errors",
      "behavior.pipeline.duration_ms",
      "behavior.pipeline.cache_hit",
      "behavior.pipeline.cache_miss",
      "behavior.pipeline.events_truncated",
      "behavior.abc.created",
      "behavior.intervention.completed",
      "behavior.apply.duplicate",
      "behavior.apply.total",
      "behavior.loader.shadow.pattern_diff_count",
      "behavior.loader.shadow.recommendation_diff_count",
      "behavior.cache.redis_unavailable",
      "behavior.retention.domain_blocked_total",
      "crisis.eval.truncated_input",
    ]) {
      expect(src).toContain(name);
    }
  });
});

describe("outbox stuck_count", () => {
  it("counts unpublished rows at or above maxAttempts", async () => {
    const storage = new MemoryStorage();
    const envelope = sampleEnvelope();
    await storage.insertOutboxEvent({
      eventId: envelope.eventId,
      aggregateType: "behavior_event",
      aggregateId: "1",
      eventType: envelope.type,
      payload: envelope as unknown as Record<string, unknown>,
      attemptCount: 100,
    });
    expect(await storage.countStuckOutboxEvents(100)).toBe(1);
    expect(await storage.countStuckOutboxEvents(101)).toBe(0);
  });

  it("counts unpublished rows still eligible for retry", async () => {
    const storage = new MemoryStorage();
    const envelope = sampleEnvelope();
    await storage.insertOutboxEvent({
      eventId: envelope.eventId,
      aggregateType: "behavior_event",
      aggregateId: "1",
      eventType: envelope.type,
      payload: envelope as unknown as Record<string, unknown>,
      attemptCount: 2,
    });
    expect(await storage.countPendingOutboxEvents(100)).toBe(1);
    expect(await storage.countPendingOutboxEvents(2)).toBe(0);
  });

  it("relay tick updates stuck gauge without throwing", async () => {
    const storage = new MemoryStorage();
    const envelope = sampleEnvelope();
    await storage.insertOutboxEvent({
      eventId: envelope.eventId,
      aggregateType: "behavior_event",
      aggregateId: "1",
      eventType: envelope.type,
      payload: envelope as unknown as Record<string, unknown>,
      attemptCount: 5,
    });

    const xadd = async () => {
      throw new Error("redis down");
    };
    const redis = {
      xadd,
      ping: async () => "PONG",
    } as unknown as import("ioredis").default;
    const relay = startOutboxRelay(storage, {
      redis,
      intervalMs: 60_000,
      maxAttempts: 3,
      batchSize: 10,
    });

    // Stuck row is not claimed (attempt_count already >= max); tick should still sample stuck_count.
    await new Promise((r) => setTimeout(r, 50));
    expect(await storage.countStuckOutboxEvents(3)).toBe(1);
    await relay.stop();
  });
});
