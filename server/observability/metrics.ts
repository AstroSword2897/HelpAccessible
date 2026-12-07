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
let crisisEvaluationDuration: Histogram | null = null;
let crisisAlertDelivery: Counter | null = null;
let crisisAlertDeliveryLatency: Histogram | null = null;
let adaptiveSnapshotConflicts: Counter | null = null;
let adaptiveEventInserts: Counter | null = null;
let adaptiveSnapshotWrites: Counter | null = null;
let sessionLogCreates: Counter | null = null;
let sessionLogPayloadFilled: Counter | null = null;
let voiceTtsFailures: Counter | null = null;
let voiceTtsFallbacks: Counter | null = null;
let voiceEnrollmentRequests: Counter | null = null;

const VOICE_FALLBACK_PROVIDERS = ["browser", "server", "unknown"] as const;
export type VoiceFallbackProvider = (typeof VOICE_FALLBACK_PROVIDERS)[number];
/**
 * success: enrolled, sample stored and profile updated · not_configured: VOICE_TTS_SERVICE_URL unset ·
 * unreachable: fetch failed · upstream_client_error: 4xx (e.g. clip too short) · upstream_server_error:
 * 5xx · bad_response: 2xx whose body is not JSON or has no enrollment id · save_failed: the voice service
 * enrolled but storing the sample or updating the profile failed.
 */
const VOICE_ENROLLMENT_OUTCOMES = [
  "success",
  "not_configured",
  "unreachable",
  "upstream_client_error",
  "upstream_server_error",
  "bad_response",
  "save_failed",
] as const;
export type VoiceEnrollmentOutcome = (typeof VOICE_ENROLLMENT_OUTCOMES)[number];
let redisPublishDuration: Histogram | null = null;
let authDualWriteAttempts: Counter | null = null;
let aacDualWriteAttempts: Counter | null = null;
let aacInferenceFallback: Counter | null = null;
let aacTierIntegrityViolations: Counter | null = null;
let aacProxyRequests: Counter | null = null;
let childModeBlockedRequests: Counter | null = null;
let playtimeEmptyAllowedList: Counter | null = null;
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
let behaviorPipelineRuns: Counter | null = null;
let behaviorPipelineErrors: Counter | null = null;
let behaviorPipelineDuration: Histogram | null = null;
let behaviorPipelineOutcomes: Counter | null = null;
let behaviorPipelineOutputValidationFailures: Counter | null = null;
let behaviorPipelineEvidenceMissing: Counter | null = null;
let behaviorPipelineCacheHits: Counter | null = null;
let behaviorPipelineCacheMisses: Counter | null = null;
let behaviorEventsTruncated: Counter | null = null;
let behaviorAbcCreated: Counter | null = null;
let behaviorInterventionCompleted: Counter | null = null;
let behaviorApplyDuplicates: Counter | null = null;
let behaviorApplyTotal: Counter | null = null;
let behaviorRecommendationLifecycle: Counter | null = null;
let behaviorCarePlanChanges: Counter | null = null;
let behaviorCarePlanCompletions: Counter | null = null;
let behaviorCarePlanTriedRecently: Counter | null = null;
let behaviorShadowPatternDiff: Counter | null = null;
let behaviorShadowRecommendationDiff: Counter | null = null;
let behaviorCacheRedisUnavailable: Counter | null = null;
let behaviorRetentionDomainBlocked: Counter | null = null;
let crisisEvalTruncatedInput: Counter | null = null;
let lapThemeResolutionTotal: Counter | null = null;
let lapThemeResolutionFallbackTotal: Counter | null = null;
let lapActivityInteractiveMs: Histogram | null = null;
/**
 * Bucket edges for Playtime time-to-interactive (AUX-146). The default OTel buckets jump from 2500 to
 * 5000, so a p95 around the 4000 ms rollback threshold could not be resolved. Edges sit on both
 * targets (2500 cached, 4000 rollback) and stop at the client's 8000 ms timeout, which is reported as a
 * status, not a latency.
 */
export const LAP_INTERACTIVE_BUCKETS_MS = [100, 250, 500, 750, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 6000, 8000];
let lapFpsBelow30Total: Counter | null = null;
let lapFpsSampleTotal: Counter | null = null;
let lapActivityTransitionMs: Histogram | null = null;
/** Trial finished → result on screen (includes the save round-trip). Errors are labelled, not dropped. */
export const LAP_TRANSITION_BUCKETS_MS = [50, 100, 250, 500, 750, 1000, 1500, 2000, 3000, 5000, 8000, 15000];
/** Where the activity's resources came from between mount and first interactive (see playtimeRum.ts). */
export type LapLoadCache = "cached" | "cold" | "none" | "unavailable";
let assessmentShadowRuns: Counter | null = null;
let assessmentShadowErrors: Counter | null = null;
let assessmentShadowSupportDiff: Counter | null = null;

/** Null means inventory has not been sampled successfully yet; do not export a misleading zero. */
let behaviorCarePlanItemsCurrentValue: number | null = null;

export const BEHAVIOR_PIPELINE_OUTCOMES = ["success", "failure", "fallback"] as const;
export type BehaviorPipelineOutcome = (typeof BEHAVIOR_PIPELINE_OUTCOMES)[number];

export const RECOMMENDATION_LIFECYCLE_STAGES = [
  "generated",
  "presented",
  "dismissed",
  "accepted",
  "saved",
  "apply_failed",
  "duplicate",
] as const;
export type RecommendationLifecycleStage = (typeof RECOMMENDATION_LIFECYCLE_STAGES)[number];

export const CARE_PLAN_CHANGE_OPERATIONS = ["created", "updated", "removed"] as const;
export type CarePlanChangeOperation = (typeof CARE_PLAN_CHANGE_OPERATIONS)[number];

/** Latest stuck outbox count observed by the relay (for ObservableGauge). */
let outboxStuckCountValue = 0;
/** Unpublished rows still eligible for retry (attempt_count < maxAttempts). */
let outboxQueueDepthValue = 0;
/** OBS-1 §2.2: created_at (ms) of the oldest waiting outbox row; null when none is waiting. */
let outboxOldestPendingCreatedAtMs: number | null = null;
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
  crisisEvaluationDuration = m.createHistogram("crisis.evaluation.duration_ms", {
    description: "Crisis trigger evaluation duration, labeled by outcome (fired | none | error)",
    unit: "ms",
  });
  crisisAlertDelivery = m.createCounter("crisis.alert.delivery", {
    description: "Crisis alert delivery attempts, labeled by channel and outcome (delivered | failed | failed_permanent)",
  });
  crisisAlertDeliveryLatency = m.createHistogram("crisis.alert.delivery_latency_ms", {
    description: "Time from a crisis firing to its alert being delivered, labeled by channel and attempt",
    unit: "ms",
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
    description: "TTS failures (failure_code; source: device = tablet-reported, else the server component)",
  });
  voiceTtsFallbacks = m.createCounter("voice.tts_fallback_used", {
    description: "TTS fallback_used telemetry events",
  });
  voiceEnrollmentRequests = m.createCounter("voice.enrollment_requests", {
    description: "Voice enrollments proxied to the voice service, by outcome as the monolith saw it",
  });
  // Series for a fixed label set exist from the first export at 0, so the first event shows in
  // rate()/increase() (a series created by its first increment starts at 1 and that event is lost).
  for (const provider of VOICE_FALLBACK_PROVIDERS) voiceTtsFallbacks.add(0, { provider });
  for (const outcome of VOICE_ENROLLMENT_OUTCOMES) voiceEnrollmentRequests.add(0, { outcome });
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
  aacProxyRequests = m.createCounter("aac.proxy_requests_total", {
    description:
      "/api/aac/* proxy outcomes (label result: forwarded|unauthenticated|forbidden|child_mode_mismatch|bad_request|method_not_allowed|upstream_error).",
  });
  childModeBlockedRequests = m.createCounter("child_mode.blocked_requests_total", {
    description:
      "Requests refused with 403 CHILD_MODE_LOCKED (labels: source gate|handler, method). A spike means a tablet is probing caregiver routes.",
  });
  playtimeEmptyAllowedList = m.createCounter("playtime.settings_empty_allowed_list", {
    description:
      "Stored non-empty Playtime allowed lists that normalised to [] (unknown ids; fail closed). Label list: worlds|domains.",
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
  behaviorPipelineRuns = m.createCounter("behavior.pipeline.runs", {
    description: "Behavior pipeline compute runs (cache miss)",
  });
  behaviorPipelineErrors = m.createCounter("behavior.pipeline.errors", {
    description: "Behavior pipeline compute exceptions",
  });
  behaviorPipelineDuration = m.createHistogram("behavior.pipeline.duration_ms", {
    description: "Behavior pipeline compute duration",
    unit: "ms",
  });
  behaviorPipelineOutcomes = m.createCounter("behavior.pipeline.outcomes", {
    description: "Behavior pipeline compute outcomes (success, failure, or degraded fallback)",
  });
  behaviorPipelineOutputValidationFailures = m.createCounter("behavior.pipeline.output_validation_failures", {
    description: "Behavior pipeline results rejected by the caregiver-response contract",
  });
  behaviorPipelineEvidenceMissing = m.createCounter("behavior.pipeline.evidence_missing", {
    description: "Recommendations without supporting source evidence while evidence retrieval is enabled",
  });
  behaviorPipelineCacheHits = m.createCounter("behavior.pipeline.cache_hit", {
    description: "Behavior pipeline Redis cache hits",
  });
  behaviorPipelineCacheMisses = m.createCounter("behavior.pipeline.cache_miss", {
    description: "Behavior pipeline Redis cache misses",
  });
  behaviorEventsTruncated = m.createCounter("behavior.pipeline.events_truncated", {
    description: "Pipeline loads that hit BEHAVIOR_PIPELINE_MAX_EVENTS",
  });
  behaviorAbcCreated = m.createCounter("behavior.abc.created", {
    description: "ABC events created (label severity)",
  });
  behaviorInterventionCompleted = m.createCounter("behavior.intervention.completed", {
    description: "Intervention completions recorded",
  });
  behaviorApplyDuplicates = m.createCounter("behavior.apply.duplicate", {
    description: "Care-plan apply rejected as duplicate idempotency key",
  });
  behaviorApplyTotal = m.createCounter("behavior.apply.total", {
    description: "Care-plan apply attempts that reached audit",
  });
  behaviorRecommendationLifecycle = m.createCounter("behavior.recommendation.lifecycle", {
    description: "Recommendation lifecycle events, separated from saved care-plan state",
  });
  behaviorCarePlanChanges = m.createCounter("behavior.care_plan.changes", {
    description: "Care-plan item changes by caregiver operation (created, updated, or removed)",
  });
  behaviorCarePlanCompletions = m.createCounter("behavior.care_plan.completions", {
    description: "Completion events separated by current care-plan membership and duplicate status",
  });
  behaviorCarePlanTriedRecently = m.createCounter("behavior.care_plan.tried_recently", {
    description: "Saved care-plan items newly marked tried recently by a non-duplicate completion",
  });
  for (const outcome of BEHAVIOR_PIPELINE_OUTCOMES) behaviorPipelineOutcomes.add(0, { outcome });
  for (const stage of RECOMMENDATION_LIFECYCLE_STAGES) behaviorRecommendationLifecycle.add(0, { stage });
  for (const operation of CARE_PLAN_CHANGE_OPERATIONS) behaviorCarePlanChanges.add(0, { operation });
  for (const membership of ["saved", "unsaved"] as const) {
    for (const duplicate of ["true", "false"] as const) {
      behaviorCarePlanCompletions.add(0, { membership, duplicate });
    }
  }
  behaviorShadowPatternDiff = m.createCounter("behavior.loader.shadow.pattern_diff_count", {
    description: "Shadow loader pattern-set mismatches vs legacy",
  });
  behaviorShadowRecommendationDiff = m.createCounter("behavior.loader.shadow.recommendation_diff_count", {
    description: "Shadow loader top-3 intervention mismatches vs legacy",
  });
  behaviorCacheRedisUnavailable = m.createCounter("behavior.cache.redis_unavailable", {
    description: "Pipeline cache Redis get/set failures (graceful miss)",
  });
  behaviorRetentionDomainBlocked = m.createCounter("behavior.retention.domain_blocked_total", {
    description: "Retention purge skipped per domain (labels: domain, reason)",
  });
  crisisEvalTruncatedInput = m.createCounter("crisis.eval.truncated_input", {
    description: "Crisis evaluations whose recommendation input was truncated",
  });
  lapThemeResolutionTotal = m.createCounter("lap.theme_resolution_total", {
    description: "LAP theme resolutions by source",
  });
  lapThemeResolutionFallbackTotal = m.createCounter("lap.theme_resolution_fallback_total", {
    description: "LAP theme resolution fallbacks by reason",
  });
  lapActivityInteractiveMs = m.createHistogram("lap.activity_interactive_ms", {
    description: "Time from ActivityPlay mount to first interactive control",
    unit: "ms",
    advice: { explicitBucketBoundaries: LAP_INTERACTIVE_BUCKETS_MS },
  });
  lapActivityTransitionMs = m.createHistogram("lap.activity_transition_ms", {
    description: "Playtime activity transition latency as the child experiences it (transition, status labelled)",
    unit: "ms",
    advice: { explicitBucketBoundaries: LAP_TRANSITION_BUCKETS_MS },
  });
  lapFpsBelow30Total = m.createCounter("lap.fps_below_30_total", {
    description: "LAP RUM samples with steady fps below 30",
  });
  lapFpsSampleTotal = m.createCounter("lap.fps_sample_total", {
    description: "LAP RUM fps samples",
  });
  assessmentShadowRuns = m.createCounter("assessment.shadow.runs", {
    description: "Assessment Rasch shadow scoring attempts",
  });
  assessmentShadowErrors = m.createCounter("assessment.shadow.errors", {
    description: "Assessment Rasch shadow scoring failures",
  });
  assessmentShadowSupportDiff = m.createCounter("assessment.shadow.support_diff_count", {
    description: "Shadow vs deterministic support level mismatches",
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

  // Age is computed when read, so it keeps growing between relay passes instead of freezing at the last one.
  m.createObservableGauge("outbox.oldest_age", {
    description: "Age of the oldest unpublished outbox row still eligible for retry (0 when none)",
    unit: "s",
  }).addCallback((obs) => {
    const ageMs = outboxOldestPendingCreatedAtMs == null ? 0 : Date.now() - outboxOldestPendingCreatedAtMs;
    obs.observe(Math.max(0, ageMs) / 1000);
  });

  m.createObservableGauge("redis.publisher_up", {
    description:
      "Outbox relay Redis client health (1=PING ok). Not cluster-wide Redis availability.",
  }).addCallback((obs) => {
    obs.observe(redisPublisherUpValue);
  });

  m.createObservableGauge("behavior.care_plan.items_current", {
    description: "Current saved care-plan items across the configured storage",
  }).addCallback((obs) => {
    if (behaviorCarePlanItemsCurrentValue !== null) obs.observe(behaviorCarePlanItemsCurrentValue);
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

export function setOutboxOldestPendingCreatedAt(createdAt: Date | null): void {
  ensureInstruments();
  outboxOldestPendingCreatedAtMs = createdAt ? createdAt.getTime() : null;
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

export type CrisisEvaluationOutcome = "fired" | "none" | "error";

/** One crisis evaluation's wall time. No child id: labels are bounded to the outcome. */
export function recordCrisisEvaluationDuration(durationMs: number, outcome: CrisisEvaluationOutcome): void {
  ensureInstruments();
  crisisEvaluationDuration!.record(Math.max(0, durationMs), { outcome });
}

export type CrisisAlertDeliveryOutcome = "delivered" | "failed" | "failed_permanent";

/**
 * One crisis alert delivery attempt. `latencyMs` (crisis fired → delivered) is recorded only for a
 * delivered alert. `attempt` is bounded by the retry count, so it is a safe label; no recipient or
 * child id is ever a label.
 */
export function recordCrisisAlertDelivery(args: {
  channel: "email";
  outcome: CrisisAlertDeliveryOutcome;
  attempt: number;
  latencyMs?: number;
}): void {
  ensureInstruments();
  crisisAlertDelivery!.add(1, { channel: args.channel, outcome: args.outcome });
  if (args.outcome === "delivered" && args.latencyMs !== undefined) {
    crisisAlertDeliveryLatency!.record(Math.max(0, args.latencyMs), {
      channel: args.channel,
      attempt: String(args.attempt),
    });
  }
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

/** Who reported a TTS failure: the tablet ("device") or a server component of voice_system_events. */
export type VoiceFailureSource = "device" | "client" | "routes" | "node_proxy" | "voice_service" | "unknown";

export function recordVoiceTtsFailure(failureCode: string, source: VoiceFailureSource = "unknown"): void {
  ensureInstruments();
  voiceTtsFailures!.add(1, { failure_code: failureCode.slice(0, 64), source });
}

/** `provider` tells the browser speech fallback (AUX-60) from the server stream → buffered one. */
export function recordVoiceTtsFallback(provider: VoiceFallbackProvider = "unknown"): void {
  ensureInstruments();
  voiceTtsFallbacks!.add(1, { provider });
}

/** One proxied enrollment, classified by what the monolith saw (the voice service has its own histogram). */
export function recordVoiceEnrollmentRequest(outcome: VoiceEnrollmentOutcome): void {
  ensureInstruments();
  voiceEnrollmentRequests!.add(1, { outcome });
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

export type AacProxyResult =
  | "forwarded"
  | "unauthenticated"
  | "forbidden"
  | "child_mode_mismatch"
  | "bad_request"
  | "method_not_allowed"
  | "upstream_error";

export function recordAacProxyRequest(result: AacProxyResult): void {
  ensureInstruments();
  aacProxyRequests!.add(1, { result });
}

const CHILD_MODE_METHOD_LABELS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

export function recordPlaytimeEmptyAllowedList(list: "worlds" | "domains"): void {
  ensureInstruments();
  playtimeEmptyAllowedList!.add(1, { list });
}

/** source: "gate" = childModeGate allowlist; "handler" = a caregiver-write handler's own check. */
export function recordChildModeBlocked(source: "gate" | "handler", method: string): void {
  ensureInstruments();
  childModeBlockedRequests!.add(1, {
    source,
    method: CHILD_MODE_METHOD_LABELS.has(method) ? method : "OTHER",
  });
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

export function recordBehaviorPipelineRun(): void {
  ensureInstruments();
  behaviorPipelineRuns!.add(1);
}

export function recordBehaviorPipelineError(): void {
  ensureInstruments();
  behaviorPipelineErrors!.add(1);
}

export function recordBehaviorPipelineDuration(ms: number): void {
  ensureInstruments();
  behaviorPipelineDuration!.record(Math.max(0, ms));
}

export function recordBehaviorPipelineOutcome(outcome: BehaviorPipelineOutcome): void {
  ensureInstruments();
  behaviorPipelineOutcomes!.add(1, { outcome });
}

export function recordBehaviorPipelineOutputValidationFailure(): void {
  ensureInstruments();
  behaviorPipelineOutputValidationFailures!.add(1);
}

export function recordBehaviorPipelineEvidenceMissing(count = 1): void {
  if (count <= 0) return;
  ensureInstruments();
  behaviorPipelineEvidenceMissing!.add(count);
}

export function recordBehaviorPipelineCacheHit(): void {
  ensureInstruments();
  behaviorPipelineCacheHits!.add(1);
}

export function recordBehaviorPipelineCacheMiss(): void {
  ensureInstruments();
  behaviorPipelineCacheMisses!.add(1);
}

export function recordBehaviorEventsTruncated(): void {
  ensureInstruments();
  behaviorEventsTruncated!.add(1);
}

export function recordBehaviorAbcCreated(severity: string): void {
  ensureInstruments();
  behaviorAbcCreated!.add(1, { severity: severity.slice(0, 16) });
}

export function recordBehaviorInterventionCompleted(): void {
  ensureInstruments();
  behaviorInterventionCompleted!.add(1);
}

export function recordBehaviorApplyDuplicate(): void {
  ensureInstruments();
  behaviorApplyDuplicates!.add(1);
}

export function recordBehaviorApplyTotal(): void {
  ensureInstruments();
  behaviorApplyTotal!.add(1);
}

export function recordBehaviorRecommendationLifecycle(
  stage: RecommendationLifecycleStage,
  count = 1,
): void {
  if (count <= 0) return;
  ensureInstruments();
  behaviorRecommendationLifecycle!.add(count, { stage });
}

export function recordBehaviorCarePlanChange(operation: CarePlanChangeOperation, count = 1): void {
  if (count <= 0) return;
  ensureInstruments();
  behaviorCarePlanChanges!.add(count, { operation });
}

export function recordBehaviorCarePlanCompletion(args: {
  membership: "saved" | "unsaved";
  duplicate: boolean;
}): void {
  ensureInstruments();
  behaviorCarePlanCompletions!.add(1, {
    membership: args.membership,
    duplicate: String(args.duplicate),
  });
}

export function recordBehaviorCarePlanTriedRecently(): void {
  ensureInstruments();
  behaviorCarePlanTriedRecently!.add(1);
}

export function setBehaviorCarePlanItemsCurrent(count: number): void {
  ensureInstruments();
  behaviorCarePlanItemsCurrentValue = Math.max(0, Math.floor(count));
}

export function recordBehaviorShadowPatternDiff(): void {
  ensureInstruments();
  behaviorShadowPatternDiff!.add(1);
}

export function recordBehaviorShadowRecommendationDiff(): void {
  ensureInstruments();
  behaviorShadowRecommendationDiff!.add(1);
}

export function recordAssessmentShadowRun(): void {
  ensureInstruments();
  assessmentShadowRuns!.add(1);
}

export function recordAssessmentShadowError(): void {
  ensureInstruments();
  assessmentShadowErrors!.add(1);
}

export function recordAssessmentShadowSupportDiff(): void {
  ensureInstruments();
  assessmentShadowSupportDiff!.add(1);
}

export function recordBehaviorCacheRedisUnavailable(): void {
  ensureInstruments();
  behaviorCacheRedisUnavailable!.add(1);
}

export function recordBehaviorRetentionDomainBlocked(domain: string, reason: string): void {
  ensureInstruments();
  behaviorRetentionDomainBlocked!.add(1, {
    domain: domain.slice(0, 48),
    reason: reason.slice(0, 48),
  });
}

export function recordCrisisEvalTruncatedInput(): void {
  ensureInstruments();
  crisisEvalTruncatedInput!.add(1);
}

export function recordLapThemeResolution(source: string): void {
  ensureInstruments();
  lapThemeResolutionTotal!.add(1, { source: source.slice(0, 32) });
}

export function recordLapThemeResolutionFallback(reason: string): void {
  ensureInstruments();
  lapThemeResolutionFallbackTotal!.add(1, { reason: reason.slice(0, 32) });
}

export function recordLapActivityInteractiveMs(
  ms: number,
  trafficType?: string,
  loadCache?: LapLoadCache,
): void {
  ensureInstruments();
  lapActivityInteractiveMs!.record(ms, {
    ...(trafficType ? { traffic_type: trafficType.slice(0, 32) } : {}),
    ...(loadCache ? { load_cache: loadCache } : {}),
  });
}

export function recordLapActivityTransitionMs(
  ms: number,
  labels: { transition: "trial_result"; status: "ok" | "error"; trafficType: string },
): void {
  ensureInstruments();
  lapActivityTransitionMs!.record(ms, {
    transition: labels.transition,
    status: labels.status,
    traffic_type: labels.trafficType.slice(0, 32),
  });
}

export function recordLapFpsSample(below30: boolean, trafficType?: string): void {
  ensureInstruments();
  const attrs = trafficType ? { traffic_type: trafficType.slice(0, 32) } : {};
  lapFpsSampleTotal!.add(1, attrs);
  if (below30) lapFpsBelow30Total!.add(1, attrs);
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
