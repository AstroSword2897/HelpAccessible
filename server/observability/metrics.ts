/**
 * Manual meters/spans for domain instrumentation.
 * Safe when OTEL is off: API no-ops without an SDK registered.
 */
import {
  metrics,
  trace,
  SpanStatusCode,
  type Counter,
  type Histogram,
  type Meter,
  type Tracer,
} from "@opentelemetry/api";

const METER_NAME = "auxel";
const TRACER_NAME = "auxel";

let meter: Meter | null = null;
let tracer: Tracer | null = null;

let outboxBatches: Counter | null = null;
let outboxPublished: Counter | null = null;
let outboxFailures: Counter | null = null;
let outboxTickDuration: Histogram | null = null;
let outboxPollDuration: Histogram | null = null;
let outboxPublishDuration: Histogram | null = null;
let outboxInsertDuration: Histogram | null = null;
let crisisEvaluations: Counter | null = null;
let crisisFired: Counter | null = null;
let crisisSuppressed: Counter | null = null;
let crisisOutcomes: Counter | null = null;
let adaptiveSnapshotConflicts: Counter | null = null;
let adaptiveEventInserts: Counter | null = null;
let adaptiveSnapshotWrites: Counter | null = null;
let sessionLogCreates: Counter | null = null;
let sessionLogPayloadFilled: Counter | null = null;
let voiceTtsFailures: Counter | null = null;
let voiceTtsFallbacks: Counter | null = null;
let redisPublishDuration: Histogram | null = null;
let authDualWriteAttempts: Counter | null = null;
let aacDualWriteAttempts: Counter | null = null;
let aacInferenceFallback: Counter | null = null;
let aacTierIntegrityViolations: Counter | null = null;
let authVerifyViaServiceTotal: Counter | null = null;
let authVerifyViaServiceDuration: Histogram | null = null;
let instructionalDecisionCommitted: Counter | null = null;
let instructionalSafetyCriticalApplied: Counter | null = null;
let instructionalSafetyCriticalHaltActive: Counter | null = null;
let instructionalTalkInvariantReject: Counter | null = null;
let instructionalChoiceFloorReject: Counter | null = null;
let instructionalReviewOpen: Counter | null = null;
let instructionalPilotHaltActive: Counter | null = null;
let instructionalAdverseLandscapeFlip: Counter | null = null;

/** Latest stuck outbox count observed by the relay (for ObservableGauge). */
let outboxStuckCountValue = 0;
/** Unpublished rows still eligible for retry (attempt_count < maxAttempts). */
let outboxQueueDepthValue = 0;
/** 1 when outbox relay Redis client last PING succeeded; 0 otherwise. Publisher-scoped. */
let redisPublisherUpValue = 0;

function getMeter(): Meter {
  if (!meter) meter = metrics.getMeter(METER_NAME);
  return meter;
}

function getTracer(): Tracer {
  if (!tracer) tracer = trace.getTracer(TRACER_NAME);
  return tracer;
}

function ensureInstruments(): void {
  if (outboxBatches) return;
  const m = getMeter();
  outboxBatches = m.createCounter("outbox.batches", {
    description: "Outbox relay tick batches processed",
  });
  outboxPublished = m.createCounter("outbox.published", {
    description: "Outbox events successfully published to Redis Streams",
  });
  outboxFailures = m.createCounter("outbox.failures", {
    description: "Outbox publish handler failures in a relay batch",
  });
  outboxTickDuration = m.createHistogram("outbox.tick_duration_ms", {
    description: "Outbox relay tick duration in milliseconds",
    unit: "ms",
  });
  outboxPollDuration = m.createHistogram("outbox.poll_duration_ms", {
    description: "Time to claim/process an outbox batch (excluding per-row publish instrumentation)",
    unit: "ms",
  });
  outboxPublishDuration = m.createHistogram("outbox.publish_duration_ms", {
    description: "Per-event outbox → Redis publish duration",
    unit: "ms",
  });
  outboxInsertDuration = m.createHistogram("outbox.insert_duration_ms", {
    description: "Latency of inserting an outbox_events row",
    unit: "ms",
  });
  crisisEvaluations = m.createCounter("crisis.evaluations", {
    description: "Crisis trigger evaluations",
  });
  crisisFired = m.createCounter("crisis.fired", {
    description: "Crisis triggers that fired (not suppressed)",
  });
  crisisSuppressed = m.createCounter("crisis.suppressed", {
    description: "Crisis triggers suppressed by active rules",
  });
  crisisOutcomes = m.createCounter("crisis.outcomes", {
    description: "Crisis trigger outcomes labeled by trigger_type and outcome",
  });
  adaptiveSnapshotConflicts = m.createCounter("adaptive.snapshot_conflict_count", {
    description: "Adaptive state transition unique/conflict failures",
  });
  adaptiveEventInserts = m.createCounter("adaptive.events_inserted", {
    description: "Narrow adaptive_events rows inserted (V2 dual-write)",
  });
  adaptiveSnapshotWrites = m.createCounter("adaptive.snapshots_written", {
    description: "Legacy adaptive_state_snapshots rows written",
  });
  sessionLogCreates = m.createCounter("session_logs.creates", {
    description: "Session log rows created",
  });
  sessionLogPayloadFilled = m.createCounter("session_logs.payload_filled", {
    description: "Session log creates that included a structured payload",
  });
  voiceTtsFailures = m.createCounter("voice.tts_failed", {
    description: "TTS failure telemetry events (failure_code labeled)",
  });
  voiceTtsFallbacks = m.createCounter("voice.tts_fallback_used", {
    description: "TTS fallback_used telemetry events",
  });
  redisPublishDuration = m.createHistogram("redis.publish_duration_ms", {
    description: "Redis Streams XADD latency for domain event publish",
    unit: "ms",
  });
  authDualWriteAttempts = m.createCounter("auth.dual_write_attempts", {
    description:
      "Auth schema dual-write shadow attempts (labels: table, operation, status). Low cardinality only.",
  });
  aacDualWriteAttempts = m.createCounter("aac.dual_write_attempts", {
    description: "AAC schema dual-write shadow attempts (labels: table, operation, status).",
  });
  aacInferenceFallback = m.createCounter("aac.inference_fallback_total", {
    description: "AAC inference fallbacks (label reason).",
  });
  aacTierIntegrityViolations = m.createCounter("aac.tier_integrity_violation_total", {
    description: "Inference rankings that would move tiles across frequency tiers.",
  });
  authVerifyViaServiceTotal = m.createCounter("auth.verify_via_service_total", {
    description:
      "Session verify-via-auth-service outcomes (label result: success|unauthorized|upstream_timeout|upstream_error|contract_mismatch).",
  });
  authVerifyViaServiceDuration = m.createHistogram("auth.verify_via_service_duration_seconds", {
    description: "Auth-service session verify round-trip latency in seconds",
    unit: "s",
  });
  instructionalDecisionCommitted = m.createCounter("instructional.decision_committed", {
    description: "Instructional safety decisions persisted (labels: reason, applied)",
  });
  instructionalSafetyCriticalApplied = m.createCounter("instructional.safety_critical_applied", {
    description: "Allowlisted safety-critical accommodations applied",
  });
  instructionalSafetyCriticalHaltActive = m.createCounter("instructional.safety_critical_halt_active", {
    description: "Safety-critical halt rejections",
  });
  instructionalTalkInvariantReject = m.createCounter("instructional.talk_invariant_reject", {
    description: "Candidates rejected for hiding Talk",
  });
  instructionalChoiceFloorReject = m.createCounter("instructional.choice_floor_reject", {
    description: "Candidates rejected for dropping choices below the floor",
  });
  instructionalReviewOpen = m.createCounter("instructional.review_open", {
    description: "Review-queue rows opened",
  });
  instructionalPilotHaltActive = m.createCounter("instructional.pilot_halt_active", {
    description: "Pilot halt rejections",
  });
  instructionalAdverseLandscapeFlip = m.createCounter("instructional.adverse_landscape_flip", {
    description: "Unexpected landscape flips during a consented pilot",
  });

  m.createObservableGauge("outbox.stuck_count", {
    description: "Unpublished outbox rows with attempt_count >= maxAttempts",
  }).addCallback((obs) => {
    obs.observe(outboxStuckCountValue);
  });

  m.createObservableGauge("outbox.queue_depth", {
    description: "Unpublished outbox rows still eligible for retry (attempt_count < maxAttempts)",
  }).addCallback((obs) => {
    obs.observe(outboxQueueDepthValue);
  });

  m.createObservableGauge("redis.publisher_up", {
    description:
      "Outbox relay Redis client health (1=PING ok). Not cluster-wide Redis availability.",
  }).addCallback((obs) => {
    obs.observe(redisPublisherUpValue);
  });
}

export function setOutboxStuckCount(count: number): void {
  ensureInstruments();
  outboxStuckCountValue = Math.max(0, count);
}

export function setOutboxQueueDepth(count: number): void {
  ensureInstruments();
  outboxQueueDepthValue = Math.max(0, count);
}

export function setRedisPublisherUp(up: boolean): void {
  ensureInstruments();
  redisPublisherUpValue = up ? 1 : 0;
}

export function recordOutboxBatch(result: {
  published: number;
  failed: number;
  durationMs: number;
  pollDurationMs?: number;
}): void {
  ensureInstruments();
  outboxBatches!.add(1);
  if (result.published > 0) outboxPublished!.add(result.published);
  if (result.failed > 0) outboxFailures!.add(result.failed);
  outboxTickDuration!.record(result.durationMs);
  if (result.pollDurationMs != null) outboxPollDuration!.record(result.pollDurationMs);
}

export function recordOutboxPublishDuration(durationMs: number): void {
  ensureInstruments();
  outboxPublishDuration!.record(durationMs);
  redisPublishDuration!.record(durationMs);
}

export function recordOutboxInsertDuration(durationMs: number): void {
  ensureInstruments();
  outboxInsertDuration!.record(durationMs);
}

export function recordCrisisEvaluation(result: {
  fired: number;
  suppressed: number;
}): void {
  ensureInstruments();
  crisisEvaluations!.add(1);
  if (result.fired > 0) crisisFired!.add(result.fired);
  if (result.suppressed > 0) crisisSuppressed!.add(result.suppressed);
}

export function recordCrisisOutcome(triggerType: string, outcome: "fired" | "suppressed" | "none"): void {
  ensureInstruments();
  crisisOutcomes!.add(1, { trigger_type: triggerType, outcome });
}

export function recordAdaptiveSnapshotConflict(): void {
  ensureInstruments();
  adaptiveSnapshotConflicts!.add(1);
}

export function recordAdaptiveEventInsert(): void {
  ensureInstruments();
  adaptiveEventInserts!.add(1);
}

export function recordAdaptiveSnapshotWrite(): void {
  ensureInstruments();
  adaptiveSnapshotWrites!.add(1);
}

export function recordSessionLogCreate(hasPayload: boolean): void {
  ensureInstruments();
  sessionLogCreates!.add(1);
  if (hasPayload) sessionLogPayloadFilled!.add(1);
}

export function recordVoiceTtsFailure(failureCode: string): void {
  ensureInstruments();
  voiceTtsFailures!.add(1, { failure_code: failureCode.slice(0, 64) });
}

export function recordVoiceTtsFallback(): void {
  ensureInstruments();
  voiceTtsFallbacks!.add(1);
}

export function recordAuthDualWriteAttempt(args: {
  table: "users" | "sessions" | "therapist_invites" | "therapist_child_links";
  operation: "insert" | "update" | "delete";
  status: "success" | "failure";
}): void {
  ensureInstruments();
  authDualWriteAttempts!.add(1, {
    table: args.table,
    operation: args.operation,
    status: args.status,
  });
}

export function recordAacDualWriteAttempt(args: {
  table: "tablet_events" | "boards" | "tiles" | "child_board_settings";
  operation: "insert" | "update" | "delete";
  status: "success" | "failure";
}): void {
  ensureInstruments();
  aacDualWriteAttempts!.add(1, {
    table: args.table,
    operation: args.operation,
    status: args.status,
  });
}

export function recordAacInferenceFallback(reason: string): void {
  ensureInstruments();
  aacInferenceFallback!.add(1, { reason: reason.slice(0, 32) });
}

export function recordAacTierIntegrityViolation(): void {
  ensureInstruments();
  aacTierIntegrityViolations!.add(1);
}

export type AuthVerifyViaServiceResult =
  | "success"
  | "unauthorized"
  | "upstream_timeout"
  | "upstream_error"
  | "contract_mismatch";

export function recordAuthVerifyViaService(args: {
  result: AuthVerifyViaServiceResult;
  durationMs: number;
}): void {
  ensureInstruments();
  authVerifyViaServiceTotal!.add(1, { result: args.result });
  authVerifyViaServiceDuration!.record(Math.max(0, args.durationMs) / 1000);
}

export function recordInstructionalDecisionCommitted(args: {
  reason: string;
  applied: boolean;
}): void {
  ensureInstruments();
  instructionalDecisionCommitted!.add(1, {
    reason: args.reason.slice(0, 64),
    applied: args.applied ? "true" : "false",
  });
}

export function recordInstructionalSafetyCriticalApplied(): void {
  ensureInstruments();
  instructionalSafetyCriticalApplied!.add(1);
}

export function recordInstructionalSafetyCriticalHaltActive(): void {
  ensureInstruments();
  instructionalSafetyCriticalHaltActive!.add(1);
}

export function recordInstructionalTalkInvariantReject(): void {
  ensureInstruments();
  instructionalTalkInvariantReject!.add(1);
}

export function recordInstructionalChoiceFloorReject(): void {
  ensureInstruments();
  instructionalChoiceFloorReject!.add(1);
}

export function recordInstructionalReviewOpen(): void {
  ensureInstruments();
  instructionalReviewOpen!.add(1);
}

export function recordInstructionalPilotHaltActive(): void {
  ensureInstruments();
  instructionalPilotHaltActive!.add(1);
}

export function recordInstructionalAdverseLandscapeFlip(): void {
  ensureInstruments();
  instructionalAdverseLandscapeFlip!.add(1);
}

export function recordInstructionalDecisionMetrics(decision: {
  reason: string;
  applied: boolean;
}): void {
  recordInstructionalDecisionCommitted(decision);
  if (decision.applied && decision.reason === "safety_critical_accommodation") {
    recordInstructionalSafetyCriticalApplied();
  }
  if (decision.reason === "safety_path_halted") {
    recordInstructionalSafetyCriticalHaltActive();
  }
  if (decision.reason === "halt_active") {
    recordInstructionalPilotHaltActive();
  }
  if (decision.reason === "communication_safety_violation") {
    recordInstructionalTalkInvariantReject();
  }
  if (decision.reason === "choice_limit_violation") {
    recordInstructionalChoiceFloorReject();
  }
}

export async function withSpan<T>(
  name: string,
  attrs: Record<string, string | number | boolean>,
  fn: () => Promise<T>,
): Promise<T> {
  ensureInstruments();
  return getTracer().startActiveSpan(name, { attributes: attrs }, async (span) => {
    try {
      const result = await fn();
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: err instanceof Error ? err.message : String(err),
      });
      span.recordException(err as Error);
      throw err;
    } finally {
      span.end();
    }
  });
}

/** Postgres unique_violation / memory duplicate messages. */
export function isAdaptiveSnapshotConflictError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string; cause?: unknown };
  if (e.code === "23505") return true;
  const msg = (e.message ?? String(err)).toLowerCase();
  if (
    msg.includes("unique") ||
    msg.includes("duplicate") ||
    msg.includes("conflict") ||
    msg.includes("already exists")
  ) {
    return true;
  }
  if (e.cause) return isAdaptiveSnapshotConflictError(e.cause);
  return false;
}
