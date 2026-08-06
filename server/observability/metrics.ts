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
import type { VoiceUsageEventType as VoiceUsageEventTypeLabel } from "@shared/schema";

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
let redisPublishDuration: Histogram | null = null;
let authDualWriteAttempts: Counter | null = null;
let voiceDualWriteAttempts: Counter | null = null;
let voiceObjectDualWriteAttempts: Counter | null = null;
let voiceObjectReadFallbacks: Counter | null = null;
let voiceUsageEvents: Counter | null = null;
let voiceEnrollmentAttempts: Counter | null = null;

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
  redisPublishDuration = m.createHistogram("redis.publish_duration_ms", {
    description: "Redis Streams XADD latency for domain event publish",
    unit: "ms",
  });
  authDualWriteAttempts = m.createCounter("auth.dual_write_attempts", {
    description:
      "Auth schema dual-write shadow attempts (labels: table, operation, status). Low cardinality only.",
  });
  voiceDualWriteAttempts = m.createCounter("voice.dual_write_attempts", {
    description:
      "Voice schema dual-write shadow attempts (labels: table, operation, status). Low cardinality only.",
  });
  voiceObjectDualWriteAttempts = m.createCounter("voice.object_dual_write_attempts", {
    description:
      "Voice object dual-write attempts (labels: operation, status). Low cardinality only.",
  });
  voiceObjectReadFallbacks = m.createCounter("voice.object_read_fallbacks", {
    description: "Voice sample reads served from the namespaced fallback key.",
  });
  voiceUsageEvents = m.createCounter("voice.usage_events", {
    description:
      "Behavioral voice usage events recorded (labels: event_type). Used to derive the " +
      "fallback-to-browser-speech rate as fallback_used / tts_requested. Low cardinality only.",
  });
  voiceEnrollmentAttempts = m.createCounter("voice.enrollment_attempts", {
    description: "Voice enrollment attempts (labels: outcome: success|failure).",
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

export function recordVoiceDualWriteAttempt(args: {
  table: "enrollments" | "voice_usage_events" | "voice_system_events" | "pronunciation_overrides";
  operation: "insert" | "update" | "delete";
  status: "success" | "failure";
}): void {
  ensureInstruments();
  voiceDualWriteAttempts!.add(1, {
    table: args.table,
    operation: args.operation,
    status: args.status,
  });
}

export function recordVoiceObjectDualWriteAttempt(args: {
  operation: "store" | "delete";
  status: "success" | "failure";
}): void {
  ensureInstruments();
  voiceObjectDualWriteAttempts!.add(1, args);
}

export function recordVoiceObjectReadFallback(): void {
  ensureInstruments();
  voiceObjectReadFallbacks!.add(1);
}

export function recordVoiceUsageEvent(eventType: VoiceUsageEventTypeLabel): void {
  ensureInstruments();
  voiceUsageEvents!.add(1, { event_type: eventType });
}

export function recordVoiceEnrollmentAttempt(outcome: "success" | "failure"): void {
  ensureInstruments();
  voiceEnrollmentAttempts!.add(1, { outcome });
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
