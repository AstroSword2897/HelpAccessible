import { z } from 'zod';
import {
  outcomeReportBodySchema,
  outcomeReportListQuerySchema,
  outcomeReportListResponseSchema,
  outcomeReportSchema,
} from "./behavior/outcomeReportSchemas";
import {
  insertChildProfileSchema,
  insertPlaytimeSettingsSchema,
  insertSessionLogSchema,
  insertPromptSchema,
  insertCarePlanItemSchema,
  insertSkillAssessmentSchema,
  submitSkillAssessmentInputSchema,
  insertTabletEventSchema,
  insertBehaviorEventSchema,
  childProfiles,
  carePlanItems,
  mailAttachments,
  mailMessages,
  mailProviderConnections,
  mailboxes,
  sessionLogs,
  voiceUsageEvents,
  prompts,
  skillAssessments,
  tabletEvents,
  tabletEventTypeSchema,
  behaviorEvents,
  behaviorEventSeveritySchema,
} from './schema';
import { passwordSchema } from './passwordPolicy';
import {
  adaptiveAuditEntrySchema,
  adaptiveHistoryEntrySchema,
  adaptiveStateSnapshotSchema,
} from './adaptive/snapshots';
import { adaptiveEventEnvelopeSchema } from './adaptive/events';
import { derivedUiContractSchema } from './adaptive/uiContract';
import { behaviorPatternSummarySchema } from './behaviorPatterns';
import { behaviorRecommendationsSchema } from './behavior/recommendations';
import { evidenceSetSchema } from './rag/evidence';
import {
  applyRecommendationsBodySchema,
  applyRecommendationsResponseSchema,
  interventionCompleteBodySchema,
  interventionCompleteResponseSchema,
  outcomesQuerySchema,
  outcomeResponseSchema,
} from './behavior/phase3Schemas';
import type { LearnerJourneyResult } from './behavior/journey/types';
import {
  learnerProfileInputSchema,
  learnerProfileResponseSchema,
} from './behavior/learnerProfileSchema';
import {
  instructionalDecisionRowSchema,
  instructionalReviewQueueRowSchema,
} from './instructional-safety/instructionalDecisions';
import { instructionalSafetyCandidateSchema } from './instructional-safety/candidate';
import { instructionalSafetyDecisionSchema } from './instructional-safety/decision';
import {
  playCommDraftInputSchema,
  playCommSendInputSchema,
  playCommAacShadowQuerySchema,
  playCommAacExpansionsQuerySchema,
  playCommSupportPlanWriteInputSchema,
  playCommDraftResponseSchema,
  playCommAacShadowResponseSchema,
  playCommHelpMeSayMoreResponseSchema,
  playCommEventAcceptedSchema,
  playCommSupportPlanListResponseSchema,
  playCommSupportPlanWriteResponseSchema,
  playCommListFunctionalSupportEventsQuerySchema,
  playCommListFunctionalSupportEventsResponseSchema,
  functionalSupportEventSchema,
  partnerResponseEventSchema,
  repairActionUsedEventSchema,
} from './learn-and-play/play-comm';
import { PARENTAL_PIN_RESET_CODE_PATTERN, PIN_PATTERN } from './parentalControls';

// Make this more preminent
export const errorSchemas = {
  validation: z.object({
    message: z.string(),
    field: z.string().optional(),
  }),
  notFound: z.object({
    message: z.string(),
  }),
  forbidden: z.object({
    message: z.string(),
  }),
  internal: z.object({
    message: z.string(),
  }),
};

/** Body for neural TTS (buffering + streaming). Forwarded to Coqui as inference knobs where supported. */
export const voiceSpeakBodySchema = z.object({
  childId: z.number().int().positive().optional(),
  text: z.string().min(1).max(500),
  /** XTTS `inference(..., speed=)` — length scaling (0.5–2). */
  speed: z.number().min(0.5).max(2).optional(),
  /** Sampling temperature; higher = more variable prosody. */
  temperature: z.number().min(0.1).max(1.5).optional(),
  lengthPenalty: z.number().min(0.5).max(2).optional(),
  repetitionPenalty: z.number().min(0.5).max(20).optional(),
  topK: z.number().int().min(1).max(100).optional(),
  topP: z.number().min(0.05).max(1).optional(),
  /** Tone preset — maps to temperature + speed on the Python side. */
  emotion: z.enum(['neutral', 'happy', 'calm', 'serious', 'excited', 'whisper', 'warm', 'playful']).optional(),
});

export const VOICE_CLIP_MAX_BYTES = 6 * 1024 * 1024;
export const VOICE_CLIP_BASE64_MAX_CHARS = Math.ceil(VOICE_CLIP_MAX_BYTES / 3) * 4;
export const VOICE_CLIPS_MAX_TOTAL_BYTES = VOICE_CLIP_MAX_BYTES * 12;

/** Body for multi-clip voice enrollment (guided recording wizard). */
export const voiceEnrollBodySchema = z.object({
  childId: z.number().int().positive().optional(),
  clips: z.array(
    z.object({
      audioBase64: z.string().max(VOICE_CLIP_BASE64_MAX_CHARS),
      mimeType: z.enum(['audio/webm', 'audio/mp4', 'audio/wav', 'audio/ogg']),
      /** Exact prompted phrase spoken in this clip; transcript-conditioned models use it for identity fidelity. */
      transcript: z.string().trim().min(1).max(300),
    }),
  ).min(1).max(12),
  defaultTone: z
    .enum(['neutral', 'happy', 'calm', 'serious', 'excited', 'whisper', 'warm', 'playful'])
    .optional(),
});

export const voiceTelemetryProviderSchema = z.enum(['browser', 'server', 'unknown']);
export const voiceUsageEventTypeSchema = z.enum([
  'voice_sample_enrolled',
  'voice_sample_removed',
  'tts_requested',
  'tts_succeeded',
  'tts_failed',
  'fallback_used',
]);
export const voiceAnalyticsChildContextSchema = z.object({
  childId: z.coerce.number().int().positive().optional(),
});
export const childContextQuerySchema = z.object({
  childId: z.coerce.number().int().positive().optional(),
});
/** Upper bound for any measured voice interval (latencyMs). */
export const VOICE_TELEMETRY_MAX_LATENCY_MS = 120_000;
/**
 * Oldest occurredAt the server accepts. The device queue drops events at the same age (AUX-60;
 * value pending owner confirmation in docs/backlog/AUX-60.md).
 */
export const VOICE_TELEMETRY_MAX_DELAY_MS = 7 * 24 * 60 * 60 * 1000;
/** Furthest ahead of the server clock an occurredAt may be; covers device clock drift. */
export const VOICE_TELEMETRY_MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

/** D-14: oldest ABC occurredAt accepted: the longest pattern window (patterns `windowDays` max 90). */
export const ABC_OCCURRED_AT_MAX_AGE_DAYS = 90;
/** D-14: furthest ahead of the clock an ABC occurredAt may be; covers device clock drift. */
export const ABC_OCCURRED_AT_MAX_FUTURE_MS = 5 * 60 * 1000;

/** D-14: why an ABC entry's time can't be saved, in the caregiver's words; null when it can. Client and server share it. */
export function abcOccurredAtProblem(occurredAt: Date, now: number = Date.now()): string | null {
  const t = occurredAt.getTime();
  if (Number.isNaN(t)) return "Choose when it happened.";
  if (t > now + ABC_OCCURRED_AT_MAX_FUTURE_MS) return "That time is in the future. Choose when it happened.";
  if (t < now - ABC_OCCURRED_AT_MAX_AGE_DAYS * 24 * 60 * 60 * 1000) {
    return `That time is more than ${ABC_OCCURRED_AT_MAX_AGE_DAYS} days ago.`;
  }
  return null;
}

/**
 * Whether an event carries latencyMs, and what it measures. Matches every producer in this repo:
 *   required   tts_succeeded (request → first audio), tts_failed (request → failure),
 *              fallback_used from "browser" (request → browser speech starts)
 *   forbidden  tts_requested, voice_sample_enrolled, voice_sample_removed (nothing is timed)
 *   optional   fallback_used from "server" or "unknown" (the stream → buffered retry is not timed)
 */
export function voiceEventLatencyRule(
  eventType: z.infer<typeof voiceUsageEventTypeSchema>,
  provider: z.infer<typeof voiceTelemetryProviderSchema>,
): 'required' | 'forbidden' | 'optional' {
  switch (eventType) {
    case 'tts_succeeded':
    case 'tts_failed':
      return 'required';
    case 'tts_requested':
    case 'voice_sample_enrolled':
    case 'voice_sample_removed':
      return 'forbidden';
    case 'fallback_used':
      return provider === 'browser' ? 'required' : 'optional';
  }
}

/** Field shapes only. Parse with voiceAnalyticsEventIngestSchema, which adds the cross-field rules. */
export const voiceAnalyticsEventFieldsSchema = z.object({
  childId: z.number().int().positive().optional(),
  eventType: voiceUsageEventTypeSchema,
  provider: voiceTelemetryProviderSchema.default('unknown'),
  uiActionId: z.string().min(1).max(64).regex(/^[A-Za-z][A-Za-z0-9_-]*$/).optional(),
  latencyMs: z.number().int().min(0).max(VOICE_TELEMETRY_MAX_LATENCY_MS).optional(),
  failureCode: z.string().min(1).max(64).regex(/^[a-z0-9._-]+$/).optional(),
  /** Device-generated id; a re-send with the same (childId, clientEventId) is recorded once (migration 072). */
  clientEventId: z.string().min(1).max(64).regex(/^[A-Za-z0-9-]+$/).optional(),
  /** When the event happened on the device (ISO 8601 with offset); earlier than receipt when queued. */
  occurredAt: z.string().datetime({ offset: true }).optional(),
});

/** Cross-field rules: latencyMs presence per voiceEventLatencyRule, and occurredAt inside the delivery window. */
export function checkVoiceAnalyticsEvent(
  event: z.output<typeof voiceAnalyticsEventFieldsSchema>,
  ctx: z.RefinementCtx,
): void {
  const rule = voiceEventLatencyRule(event.eventType, event.provider);
  if (rule === 'required' && event.latencyMs === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['latencyMs'],
      message: `latencyMs is required for ${event.eventType} from provider ${event.provider}`,
    });
  }
  if (rule === 'forbidden' && event.latencyMs !== undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['latencyMs'],
      message: `latencyMs is not measured for ${event.eventType}`,
    });
  }
  if (event.occurredAt === undefined) return;
  const ageMs = Date.now() - Date.parse(event.occurredAt);
  if (ageMs > VOICE_TELEMETRY_MAX_DELAY_MS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['occurredAt'],
      message: `occurredAt is older than ${VOICE_TELEMETRY_MAX_DELAY_MS} ms`,
    });
  }
  if (ageMs < -VOICE_TELEMETRY_MAX_FUTURE_SKEW_MS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['occurredAt'],
      message: `occurredAt is more than ${VOICE_TELEMETRY_MAX_FUTURE_SKEW_MS} ms ahead of the server clock`,
    });
  }
}

export const voiceAnalyticsEventIngestSchema = voiceAnalyticsEventFieldsSchema.superRefine(checkVoiceAnalyticsEvent);
export const voiceAnalyticsChildSummarySchema = z.object({
  childId: z.number().int().positive(),
  sampleEnrolled: z.boolean(),
  requestCount: z.number().int().nonnegative(),
  successCount: z.number().int().nonnegative(),
  failureCount: z.number().int().nonnegative(),
  fallbackCount: z.number().int().nonnegative(),
  providerCounts: z.object({
    browser: z.number().int().nonnegative(),
    server: z.number().int().nonnegative(),
    unknown: z.number().int().nonnegative(),
  }),
  serverLatencyP50Ms: z.number().int().nonnegative().nullable(),
  serverLatencyP95Ms: z.number().int().nonnegative().nullable(),
  lastEventAt: z.string().datetime().nullable(),
});
export const voiceAnalyticsSystemHealthSchema = z.object({
  requestCompletedCount: z.number().int().nonnegative(),
  providerUnavailableCount: z.number().int().nonnegative(),
  upstreamFailureCount: z.number().int().nonnegative(),
  consentBlockedCount: z.number().int().nonnegative(),
  streamFailedCount: z.number().int().nonnegative(),
  serverLatencyP50Ms: z.number().int().nonnegative().nullable(),
  serverLatencyP95Ms: z.number().int().nonnegative().nullable(),
  lastEventAt: z.string().datetime().nullable(),
});
export const voiceAnalyticsSummarySchema = z.object({
  childVoiceSummary: voiceAnalyticsChildSummarySchema,
  systemHealthSummary: voiceAnalyticsSystemHealthSchema,
});

export const adaptiveChildContextSchema = z.object({
  childId: z.coerce.number().int().positive(),
});

export const adaptiveHistoryQuerySchema = adaptiveChildContextSchema.extend({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const adaptiveReadModelSchema = z.object({
  snapshot: adaptiveStateSnapshotSchema,
  uiContract: derivedUiContractSchema,
  audit: adaptiveAuditEntrySchema.nullable(),
  /**
   * The latest assessment's support level (1–3), or null without one: the adaptive UI's baseline (2026-10-28). A
   * locked tablet may read this route but not /api/skill-assessment. Optional so older servers still parse.
   */
  assessmentSupportLevel: z.number().int().min(1).max(3).nullable().optional(),
});

export const emailInboxListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const emailInboxDetailQuerySchema = z.object({
  raw: z.enum(['0', '1']).optional(),
});

export const emailInboxSyncStatusSchema = z.enum([
  'ready',
  'provider_not_configured',
  'mailbox_not_configured',
  'sync_error',
]);

export const emailInboxListResponseSchema = z.object({
  connection: z.custom<typeof mailProviderConnections.$inferSelect>().nullable(),
  mailbox: z.custom<typeof mailboxes.$inferSelect>().nullable(),
  messages: z.array(z.custom<typeof mailMessages.$inferSelect>()),
  provider: z.string(),
  providerConfigured: z.boolean(),
  mailboxAddress: z.string().nullable(),
  syncStatus: emailInboxSyncStatusSchema,
  syncMessage: z.string().nullable(),
});

export const emailInboxDetailResponseSchema = z.object({
  message: z.custom<typeof mailMessages.$inferSelect>(),
  attachments: z.array(z.custom<typeof mailAttachments.$inferSelect>()),
  parsedContent: z.unknown().nullable(),
  rawMime: z.string().nullable(),
});

export const screenTimeStatusResponseSchema = z.object({
  locked: z.boolean(),
  reason: z.enum(['daily_limit', 'outside_window']).nullable(),
  remainingMinutesToday: z.number().nullable(),
});

export const playtimeSessionStateSchema = z.enum([
  'LOCKED',
  'AVAILABLE',
  'STARTING',
  'ACTIVE',
  'ENDING',
  'COMPLETED',
]);
export const playtimeSessionResponseSchema = z.object({
  state: playtimeSessionStateSchema,
  endReason: z
    .enum(['completion', 'abandonment', 'timeout', 'predictable_ending', 'flag_disabled'])
    .nullable(),
  startedAt: z.string().nullable(),
  lastHeartbeatAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  /** Required activities (subdomain ids) not yet completed in this session. */
  requiredPending: z.array(z.string()),
  /** True once the session has ended with required activities still pending. */
  requiredIncomplete: z.boolean(),
});
export const playtimeRequiredPendingErrorSchema = z.object({
  error: z.object({
    code: z.literal('REQUIRED_ACTIVITIES_PENDING'),
    message: z.string(),
    pending: z.array(z.string()),
  }),
});
export const playtimeSessionForbiddenSchema = z.object({
  error: z.object({ code: z.literal('PLAYTIME_DISABLED'), message: z.string() }),
});

export const childModeStatusResponseSchema = z.object({
  active: z.boolean(),
  childId: z.number().int().positive().nullable(),
});
export const childModeLockedErrorSchema = z.object({
  error: z.object({ code: z.literal('CHILD_MODE_LOCKED'), message: z.string() }),
});

export const playtimeSettingsResponseSchema = z.object({
  childId: z.number().int().positive(),
  playtimeEnabled: z.boolean(),
  /** null = all allowed, [] = nothing allowed. */
  allowedWorldIds: z.array(z.string()).nullable(),
  allowedDomainIds: z.array(z.string()).nullable(),
  sessionDurationMinutes: z.number().int().positive().nullable(),
  sensoryIntensity: z.enum(['calm', 'standard', 'high']),
  reducedMotion: z.boolean(),
  soundEnabled: z.boolean(),
  allowedCommunicationModalities: z.array(z.string()),
  requiredSubdomainIds: z.array(z.string()),
  customizationEnabled: z.boolean(),
  /** null = every option allowed, [] = none. */
  allowedCustomizationIds: z.array(z.string()).nullable(),
});
/**
 * What the child's tablet may learn about caregiver Playtime settings (AU-PLAY-02). Strict, so a
 * caregiver-only field (session length, modalities, the playtime on/off switch) can never be added
 * to the child-view response without changing this schema and its test. allowedWorldIds is
 * deliberately absent: the tablet gets per-location playability from world-state locationStates.
 */
export const playtimeChildViewResponseSchema = z
  .object({
    childId: z.number().int().positive(),
    allowedDomainIds: z.array(z.string()).nullable(),
    sensoryIntensity: z.enum(['calm', 'standard', 'high']),
    reducedMotion: z.boolean(),
    soundEnabled: z.boolean(),
    requiredSubdomainIds: z.array(z.string()),
  })
  .strict();
export const playtimeSettingsUpdateInputSchema = insertPlaytimeSettingsSchema
  .omit({ childId: true })
  .partial()
  .extend({
    childId: z.number().int().positive(),
    playtimeEnabled: z.boolean().optional(),
  });

const lapThemeIdSchema = z.enum(['train_station', 'dino_dig']);

/**
 * A 403 from the world-state routes is either a plain message (another family's child, a location
 * that isn't playable) or a coded error: PLAYTIME_DISABLED, CHILD_MODE_LOCKED, FORBIDDEN (a
 * therapist writing) or CUSTOMIZATION_DISABLED.
 */
const worldStateForbiddenSchema = z.union([
  errorSchemas.forbidden,
  z.object({ error: z.object({ code: z.string(), message: z.string() }) }),
]);

export const playtimeWorldStateResponseSchema = z.object({
  completedActivityCount: z.number().int().nonnegative(),
  countsByLocation: z.record(lapThemeIdSchema, z.number().int().nonnegative()),
  unlockedLocationIds: z.array(lapThemeIdSchema),
  unlockedObjectIds: z.array(z.string()),
  playableLocationIds: z.array(lapThemeIdSchema),
  locationStates: z.record(lapThemeIdSchema, z.enum(['playable', 'locked-with-progress', 'unavailable'])),
  lastVisitedLocationId: lapThemeIdSchema.nullable(),
  sensoryControls: z.object({
    sensoryIntensity: z.enum(['calm', 'standard', 'high']),
    reducedMotion: z.boolean(),
    soundEnabled: z.boolean(),
  }),
  /** AU-PLAY-05: collectibles this child has earned, by catalog id. */
  earnedItemIds: z.array(z.string()),
  /** Resolved option id -> chosen preset value id. Always complete; defaults fill the gaps. */
  customizationChoices: z.record(z.string(), z.string()),
  customizationEnabled: z.boolean(),
  /**
   * Which options the child may be offered. Resolved server-side from the caregiver's settings so
   * the tablet never receives the raw allowed-list, matching how sensoryControls is curated.
   */
  allowedCustomizationOptionIds: z.array(z.string()),
});

export const api = {
  childProfile: {
    get: {
      method: 'GET' as const,
      path: '/api/child-profile' as const,
      query: childContextQuerySchema.optional(),
      responses: {
        200: z.custom<typeof childProfiles.$inferSelect>(),
        404: errorSchemas.notFound,
      },
    },
    update: {
      method: 'PUT' as const,
      path: '/api/child-profile' as const,
      // playtimeEnabled is server-authoritative (AU-PLAY-01) — omitted here so the generic
      // client-facing profile update can never touch it, regardless of request body content.
      // A narrow caregiver-facing toggle endpoint is separate scope (AU-PLAY-02).
      input: insertChildProfileSchema.omit({ playtimeEnabled: true }).partial().extend({
        childId: z.number().int().positive().optional(),
        // D-1: the caregiver confirms setup; the server stamps setupAcknowledgedAt (a client value is never accepted).
        acknowledgeSetup: z.literal(true).optional(),
      }),
      responses: {
        200: z.custom<typeof childProfiles.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
  },
  playtimeSession: {
    start: {
      method: 'POST' as const,
      path: '/api/playtime/session/start' as const,
      input: z.object({ childId: z.number().int().positive() }),
      responses: {
        200: playtimeSessionResponseSchema,
        403: playtimeSessionForbiddenSchema,
      },
    },
    activate: {
      method: 'POST' as const,
      path: '/api/playtime/session/activate' as const,
      input: z.object({ childId: z.number().int().positive() }),
      responses: {
        200: playtimeSessionResponseSchema,
        403: playtimeSessionForbiddenSchema,
      },
    },
    heartbeat: {
      method: 'POST' as const,
      path: '/api/playtime/session/heartbeat' as const,
      input: z.object({ childId: z.number().int().positive() }),
      responses: {
        200: playtimeSessionResponseSchema,
        403: playtimeSessionForbiddenSchema,
      },
    },
    end: {
      method: 'POST' as const,
      path: '/api/playtime/session/end' as const,
      input: z.object({
        childId: z.number().int().positive(),
        reason: z.enum(['completion', 'abandonment', 'predictable_ending']),
      }),
      responses: {
        200: playtimeSessionResponseSchema,
        403: playtimeSessionForbiddenSchema,
      },
    },
    status: {
      method: 'GET' as const,
      path: '/api/playtime/session/status' as const,
      query: z.object({ childId: z.coerce.number().int().positive() }),
      responses: {
        200: playtimeSessionResponseSchema,
        403: playtimeSessionForbiddenSchema,
      },
    },
  },
  childMode: {
    enter: {
      method: 'POST' as const,
      path: '/api/child-mode/enter' as const,
      input: z.object({ childId: z.number().int().positive() }),
      responses: {
        200: childModeStatusResponseSchema,
        403: childModeLockedErrorSchema,
      },
    },
    exit: {
      method: 'POST' as const,
      path: '/api/child-mode/exit' as const,
      input: z.object({ pin: z.string().min(1).max(6).optional() }),
      responses: {
        200: childModeStatusResponseSchema,
        400: errorSchemas.validation,
        401: z.object({ ok: z.literal(false), remainingAttempts: z.number() }),
        423: z.object({ ok: z.literal(false), lockedUntil: z.string() }),
      },
    },
    status: {
      method: 'GET' as const,
      path: '/api/child-mode/status' as const,
      responses: {
        200: childModeStatusResponseSchema,
      },
    },
  },
  playtimeSettings: {
    get: {
      method: 'GET' as const,
      path: '/api/playtime/settings' as const,
      query: z.object({ childId: z.coerce.number().int().positive().optional() }),
      responses: {
        200: playtimeSettingsResponseSchema,
        404: errorSchemas.notFound,
      },
    },
    update: {
      method: 'PATCH' as const,
      path: '/api/playtime/settings' as const,
      input: playtimeSettingsUpdateInputSchema,
      responses: {
        200: playtimeSettingsResponseSchema,
        400: errorSchemas.validation,
        403: childModeLockedErrorSchema,
      },
    },
    childView: {
      method: 'GET' as const,
      path: '/api/playtime/settings/child-view' as const,
      query: z.object({ childId: z.coerce.number().int().positive().optional() }),
      responses: {
        200: playtimeChildViewResponseSchema,
        404: errorSchemas.notFound,
      },
    },
  },
  learnAndPlayWorldState: {
    get: {
      method: 'GET' as const,
      path: '/api/learn-and-play/world-state' as const,
      query: z.object({ childId: z.coerce.number().int().positive().optional() }),
      responses: {
        200: playtimeWorldStateResponseSchema,
        404: errorSchemas.notFound,
      },
    },
    visit: {
      method: 'POST' as const,
      path: '/api/learn-and-play/world-state/visit' as const,
      input: z.object({ childId: z.number().int().positive(), locationId: lapThemeIdSchema.nullable() }),
      responses: {
        200: playtimeWorldStateResponseSchema,
        403: worldStateForbiddenSchema,
      },
    },
    /** AU-PLAY-05: the child earned a specific catalog item by finishing a specific interaction. */
    progress: {
      method: 'POST' as const,
      path: '/api/learn-and-play/world-state/progress' as const,
      input: z.object({ childId: z.number().int().positive(), itemId: z.string().min(1).max(128) }),
      responses: {
        200: playtimeWorldStateResponseSchema,
        403: worldStateForbiddenSchema,
      },
    },
    /** AU-PLAY-05: the child picked a cosmetic preset. Refused unless the caregiver allows it. */
    customization: {
      method: 'POST' as const,
      path: '/api/learn-and-play/world-state/customization' as const,
      input: z.object({
        childId: z.number().int().positive(),
        optionId: z.string().min(1).max(128),
        valueId: z.string().min(1).max(64),
      }),
      responses: {
        200: playtimeWorldStateResponseSchema,
        403: worldStateForbiddenSchema,
      },
    },
    /** AU-PLAY-05: caregiver-only. Deliberately NOT on CHILD_MODE_ALLOWED_ROUTES. */
    reset: {
      method: 'POST' as const,
      path: '/api/playtime/world-state/reset' as const,
      input: z.object({ childId: z.number().int().positive() }),
      responses: {
        200: playtimeWorldStateResponseSchema,
        403: worldStateForbiddenSchema,
      },
    },
  },
  parentalControls: {
    get: {
      method: 'GET' as const,
      path: '/api/parental-controls' as const,
      responses: {
        200: z.object({ pinIsSet: z.boolean(), pinLockEnabled: z.boolean() }),
      },
    },
    setPin: {
      method: 'PUT' as const,
      path: '/api/parental-controls/pin' as const,
      input: z.object({ pin: z.string().regex(PIN_PATTERN, 'PIN must be 4-6 digits') }),
      responses: {
        200: z.object({ pinIsSet: z.boolean(), pinLockEnabled: z.boolean() }),
        400: errorSchemas.validation,
      },
    },
    updateSettings: {
      method: 'PATCH' as const,
      path: '/api/parental-controls' as const,
      input: z.object({ pinLockEnabled: z.boolean() }),
      responses: {
        200: z.object({ pinIsSet: z.boolean(), pinLockEnabled: z.boolean() }),
        400: errorSchemas.validation,
      },
    },
    verifyPin: {
      method: 'POST' as const,
      path: '/api/parental-controls/pin/verify' as const,
      input: z.object({ pin: z.string().min(1).max(6) }),
      responses: {
        200: z.object({ ok: z.literal(true) }),
        400: errorSchemas.validation,
        401: z.object({ ok: z.literal(false), remainingAttempts: z.number() }),
        423: z.object({ ok: z.literal(false), lockedUntil: z.string() }),
      },
    },
    // PIN-1: after three wrong tries, email a one-time code to the account address (the PIN is a one-way hash, so it
    // is never sent itself). Allowlisted during Child Mode — see server/security/childModeGate.ts.
    forgotPin: {
      method: 'POST' as const,
      path: '/api/parental-controls/pin/forgot' as const,
      responses: {
        200: z.object({ ok: z.literal(true), sentTo: z.string(), expiresInMinutes: z.number() }),
        400: errorSchemas.validation,
        403: z.object({ code: z.literal('forgot_pin_not_available'), message: z.string() }),
      },
    },
    resetPinWithCode: {
      method: 'POST' as const,
      path: '/api/parental-controls/pin/reset' as const,
      input: z.object({
        code: z.string().regex(PARENTAL_PIN_RESET_CODE_PATTERN, 'The code is 6 digits'),
        pin: z.string().regex(PIN_PATTERN, 'PIN must be 4-6 digits'),
      }),
      responses: {
        200: z.object({ pinIsSet: z.boolean(), pinLockEnabled: z.boolean() }),
        400: z.object({ message: z.string(), code: z.string().optional(), field: z.string().optional() }),
        401: z.object({ ok: z.literal(false), remainingAttempts: z.number() }),
      },
    },
    usageTick: {
      method: 'POST' as const,
      path: '/api/parental-controls/usage' as const,
      input: z.object({
        childId: z.number().int().positive(),
        // Client ticks once per minute and sends a whole-minute delta (normally 1) —
        // avoids rounding loss that a sub-minute delta would cause against an integer column.
        deltaMinutes: z.number().int().min(0).max(2),
      }),
      responses: {
        200: screenTimeStatusResponseSchema,
        400: errorSchemas.validation,
      },
    },
    usageStatus: {
      method: 'GET' as const,
      path: '/api/parental-controls/usage/status' as const,
      query: z.object({ childId: z.coerce.number().int().positive() }),
      responses: {
        200: screenTimeStatusResponseSchema,
      },
    },
    grantExtra: {
      method: 'POST' as const,
      path: '/api/parental-controls/usage/grant' as const,
      input: z.object({ childId: z.number().int().positive(), pin: z.string().min(1).max(6) }),
      responses: {
        200: screenTimeStatusResponseSchema,
        401: z.object({ ok: z.literal(false), remainingAttempts: z.number() }),
        423: z.object({ ok: z.literal(false), lockedUntil: z.string() }),
      },
    },
  },
  sessionLogs: {
    list: {
      method: 'GET' as const,
      path: '/api/session-logs' as const,
      query: z
        .object({
          childId: z.coerce.number().int().positive().optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
          offset: z.coerce.number().int().min(0).default(0),
          /** Inclusive lower bound on createdAt (ISO date/datetime). */
          since: z.coerce.date().optional(),
          eventType: z.string().min(1).max(64).optional(),
        })
        .partial()
        .optional(),
      responses: {
        200: z.array(z.custom<typeof sessionLogs.$inferSelect>()),
      },
    },
    dailyCounts: {
      method: 'GET' as const,
      path: '/api/session-logs/daily-counts' as const,
      query: z.object({
        childId: z.coerce.number().int().positive().optional(),
        days: z.coerce.number().int().min(1).max(90).default(7),
        eventType: z.string().min(1).max(64).optional(),
      }),
      responses: {
        200: z.array(
          z.object({
            day: z.string(), // YYYY-MM-DD (UTC calendar day)
            count: z.number().int().nonnegative(),
          }),
        ),
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/session-logs' as const,
      input: insertSessionLogSchema,
      responses: {
        201: z.custom<typeof sessionLogs.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
  },
  tabletEvents: {
    ingest: {
      method: "POST" as const,
      path: "/api/tablet/events" as const,
      input: z.object({
        /** Optional: when omitted, server resolves from session default child. */
        childId: z.coerce.number().int().positive().optional(),
        events: z
          .array(
            insertTabletEventSchema
              .pick({
                clientEventId: true,
                eventType: true,
                payload: true,
              })
              .extend({
                /** JSON bodies always send ISO strings; coerce like behavior-events. */
                occurredAt: z.coerce.date(),
              }),
          )
          .min(1)
          .max(50),
      }),
      responses: {
        201: z.object({
          accepted: z.number().int().nonnegative(),
          deduped: z.number().int().nonnegative(),
        }),
        400: errorSchemas.validation,
        404: errorSchemas.notFound,
      },
    },
    list: {
      method: "GET" as const,
      path: "/api/tablet/events" as const,
      query: z
        .object({
          childId: z.coerce.number().int().positive().optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
          offset: z.coerce.number().int().min(0).default(0),
          eventType: tabletEventTypeSchema.optional(),
        })
        .partial()
        .optional(),
      responses: {
        200: z.array(z.custom<typeof tabletEvents.$inferSelect>()),
        404: errorSchemas.notFound,
      },
    },
  },
  behaviorEvents: {
    list: {
      method: "GET" as const,
      path: "/api/behavior-events" as const,
      query: z
        .object({
          childId: z.coerce.number().int().positive().optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
          offset: z.coerce.number().int().min(0).default(0),
          severity: behaviorEventSeveritySchema.optional(),
        })
        .partial()
        .optional(),
      responses: {
        200: z.array(z.custom<typeof behaviorEvents.$inferSelect>()),
      },
    },
    create: {
      method: "POST" as const,
      path: "/api/behavior-events" as const,
      input: insertBehaviorEventSchema.extend({
        childId: z.number().int().positive().optional(),
        occurredAt: z.coerce.date().superRefine((value, ctx) => {
          const problem = abcOccurredAtProblem(value);
          if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
        }),
        contextTags: z.array(z.string()).optional(),
        notes: z.string().max(2000).optional(),
        antecedent: z.string().min(1).max(4000),
        behavior: z.string().min(1).max(4000),
        consequence: z.string().min(1).max(4000),
      }),
      responses: {
        201: z.custom<typeof behaviorEvents.$inferSelect>(),
        400: errorSchemas.validation,
        404: errorSchemas.notFound,
      },
    },
    patterns: {
      method: "GET" as const,
      path: "/api/behavior-events/patterns" as const,
      query: z
        .object({
          childId: z.coerce.number().int().positive().optional(),
          windowDays: z.coerce.number().int().min(7).max(90).default(28),
        })
        .partial()
        .optional(),
      responses: {
        200: behaviorPatternSummarySchema,
        404: errorSchemas.notFound,
      },
    },
    export: {
      method: "GET" as const,
      path: "/api/behavior/export" as const,
      query: z
        .object({
          childId: z.coerce.number().int().positive().optional(),
          windowDays: z.coerce.number().int().min(7).max(90).default(28),
        })
        .partial()
        .optional(),
      responses: {
        200: z.object({
          exportedAt: z.string().datetime(),
          childId: z.number().int().positive(),
          windowDays: z.number().int().positive(),
          behaviorEvents: z.array(z.custom<typeof behaviorEvents.$inferSelect>()),
          carePlanItems: z.array(z.custom<typeof carePlanItems.$inferSelect>()),
          interventionCompletions: z.array(z.unknown()),
          outcomeSnapshots: z.array(z.unknown()),
        }),
        404: errorSchemas.notFound,
      },
    },
  },
  behaviorRecommendations: {
    get: {
      method: "GET" as const,
      path: "/api/behavior/recommendations" as const,
      query: z
        .object({
          childId: z.coerce.number().int().positive().optional(),
          windowDays: z.coerce.number().int().min(7).max(90).default(28),
          trace: z.enum(["0", "1"]).optional(),
        })
        .partial()
        .optional(),
      responses: {
        // RAG-1 §2.1: `evidence` only with the ragEvidence flag on; every other field is the BLM's, unchanged.
        200: behaviorRecommendationsSchema.extend({ evidence: evidenceSetSchema.optional() }),
        404: errorSchemas.notFound,
      },
    },
  },
  carePlanApplyRecommendations: {
    method: "POST" as const,
    path: "/api/care-plan/apply-recommendations" as const,
    input: applyRecommendationsBodySchema,
    responses: {
      200: applyRecommendationsResponseSchema,
      400: errorSchemas.validation,
      403: errorSchemas.validation,
      404: errorSchemas.notFound,
    },
  },
  behaviorInterventionComplete: {
    method: "POST" as const,
    path: "/api/behavior/interventions/complete" as const,
    input: interventionCompleteBodySchema,
    responses: {
      200: interventionCompleteResponseSchema,
      400: errorSchemas.validation,
      403: errorSchemas.validation,
      404: errorSchemas.notFound,
      422: errorSchemas.validation,
    },
  },
  behaviorOutcomes: {
    get: {
      method: "GET" as const,
      path: "/api/behavior/outcomes" as const,
      query: outcomesQuerySchema,
      responses: {
        200: outcomeResponseSchema,
        404: errorSchemas.notFound,
      },
    },
  },
  /** Consolidation package 4 (ADR-019 §4): caregiver outcome reports, kept apart from completions. */
  behaviorOutcomeReports: {
    create: {
      method: "POST" as const,
      path: "/api/behavior/outcome-reports" as const,
      input: outcomeReportBodySchema,
      responses: {
        201: outcomeReportSchema,
        400: errorSchemas.validation,
        403: errorSchemas.validation,
        404: errorSchemas.notFound,
        422: errorSchemas.validation,
      },
    },
    list: {
      method: "GET" as const,
      path: "/api/behavior/outcome-reports" as const,
      query: outcomeReportListQuerySchema,
      responses: {
        200: outcomeReportListResponseSchema,
        403: errorSchemas.validation,
        404: errorSchemas.notFound,
      },
    },
  },
  behaviorJourney: {
    get: {
      method: "GET" as const,
      path: "/api/behavior/journey" as const,
      query: z
        .object({
          childId: z.coerce.number().int().positive().optional(),
          windowDays: z.coerce.number().int().min(7).max(90).default(28),
        })
        .partial()
        .optional(),
      responses: {
        200: z.custom<LearnerJourneyResult>(),
        404: errorSchemas.notFound,
      },
    },
  },
  learnerProfile: {
    get: {
      method: "GET" as const,
      path: "/api/behavior/learner-profile" as const,
      query: childContextQuerySchema.optional(),
      responses: {
        200: learnerProfileResponseSchema.nullable(),
        404: errorSchemas.notFound,
      },
    },
    upsert: {
      method: "PUT" as const,
      path: "/api/behavior/learner-profile" as const,
      input: learnerProfileInputSchema,
      responses: {
        200: learnerProfileResponseSchema,
        400: errorSchemas.validation,
        404: errorSchemas.notFound,
      },
    },
  },
  prompts: {
    list: {
      method: 'GET' as const,
      path: '/api/prompts' as const,
      responses: {
        200: z.array(z.custom<typeof prompts.$inferSelect>()),
      },
    },
  },
  skillAssessment: {
    getLatest: {
      method: 'GET' as const,
      path: '/api/skill-assessment' as const,
      query: childContextQuerySchema.optional(),
      responses: {
        200: z.custom<typeof skillAssessments.$inferSelect>().nullable(),
      },
    },
    submit: {
      method: 'POST' as const,
      path: '/api/skill-assessment' as const,
      input: submitSkillAssessmentInputSchema,
      responses: {
        201: z.custom<typeof skillAssessments.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
  },
  carePlanItems: {
    list: {
      method: "GET" as const,
      path: "/api/care-plan/items" as const,
      query: childContextQuerySchema.optional(),
      responses: {
        200: z.array(z.custom<typeof carePlanItems.$inferSelect>()),
        404: errorSchemas.notFound,
      },
    },
    replace: {
      method: "POST" as const,
      path: "/api/care-plan/items" as const,
      input: z.object({
        childId: z.number().int().positive(),
        items: z.array(
          z.object({
            goalText: z.string().min(1).max(500),
            reviewDate: z.coerce.date(),
            notes: z.string().max(2000).optional(),
            status: z.string().max(64).optional(),
          }),
        ),
      }),
      responses: {
        201: z.array(z.custom<typeof carePlanItems.$inferSelect>()),
        400: errorSchemas.validation,
        404: errorSchemas.notFound,
      },
    },
  },
  voiceEnroll: {
    method: 'POST' as const,
    path: '/api/communication/voice-enroll' as const,
    input: voiceEnrollBodySchema,
    responses: {
      200: z.object({ clipCount: z.number(), enrollmentStatus: z.literal("uploaded") }),
      400: z.object({ message: z.string() }),
      403: z.object({ message: z.string() }),
    },
  },
  communicationVoice: {
    upload: {
      method: 'POST' as const,
      path: '/api/communication/voice-sample' as const,
      input: z.object({
        childId: z.number().int().positive().optional(),
        audioBase64: z.string().max(10_000_000),
        mimeType: z.enum(['audio/webm', 'audio/mp4', 'audio/wav', 'audio/ogg']),
      }),
      responses: {
        200: z.custom<typeof childProfiles.$inferSelect>(),
        400: errorSchemas.validation,
        403: z.object({ message: z.string() }),
      },
    },
    get: {
      method: 'GET' as const,
      path: '/api/communication/voice-sample' as const,
      query: childContextQuerySchema.optional(),
    },
    remove: {
      method: 'DELETE' as const,
      path: '/api/communication/voice-sample' as const,
      query: childContextQuerySchema.optional(),
      responses: {
        200: z.custom<typeof childProfiles.$inferSelect>(),
        404: errorSchemas.notFound,
      },
    },
  },
  voiceAnalytics: {
    event: {
      method: 'POST' as const,
      path: '/api/voice-analytics/event' as const,
      input: voiceAnalyticsEventIngestSchema,
      responses: {
        201: z.object({ ok: z.literal(true) }),
        400: errorSchemas.validation,
        403: z.object({ message: z.string() }),
      },
    },
    list: {
      method: 'GET' as const,
      path: '/api/voice-analytics/events' as const,
      query: z
        .object({
          childId: z.coerce.number().int().positive().optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
          offset: z.coerce.number().int().min(0).default(0),
        })
        .partial()
        .optional(),
      responses: {
        200: z.array(z.custom<typeof voiceUsageEvents.$inferSelect>()),
      },
    },
    summary: {
      method: 'GET' as const,
      path: '/api/voice-analytics/summary' as const,
      query: voiceAnalyticsChildContextSchema.optional(),
      responses: {
        200: voiceAnalyticsSummarySchema,
      },
    },
  },
  adaptive: {
    getState: {
      method: 'GET' as const,
      path: '/api/adaptive/state' as const,
      query: adaptiveChildContextSchema,
      responses: {
        200: adaptiveReadModelSchema,
      },
    },
    listHistory: {
      method: 'GET' as const,
      path: '/api/adaptive/history' as const,
      query: adaptiveHistoryQuerySchema,
      responses: {
        200: z.array(adaptiveHistoryEntrySchema),
      },
    },
    applyEvent: {
      method: 'POST' as const,
      path: '/api/adaptive/event' as const,
      input: adaptiveEventEnvelopeSchema,
      responses: {
        201: adaptiveReadModelSchema,
        400: errorSchemas.validation,
      },
    },
  },
  /** Proxies to VOICE_TTS_SERVICE_URL (e.g. Coqui XTTS FastAPI) when configured. */
  voiceSpeak: {
    method: 'POST' as const,
    path: '/api/voice/speak' as const,
    input: voiceSpeakBodySchema,
  },
  /** Same body as `voiceSpeak`; streams framed WAV chunks (see docs/VOICE_ELITE.md). */
  voiceSpeakStream: {
    method: 'POST' as const,
    path: '/api/voice/speak/stream' as const,
    input: voiceSpeakBodySchema,
  },
  /** Lightweight probe: is VOICE_TTS_SERVICE_URL set and /health reachable? */
  voiceHealth: {
    method: 'GET' as const,
    path: '/api/voice/health' as const,
    responses: {
      200: z.object({
        configured: z.boolean(),
        reachable: z.boolean(),
        cuda: z.boolean().optional(),
        mps: z.boolean().optional(),
        device: z.string().optional(),
        version: z.string().optional(),
        message: z.string().optional(),
      }),
    },
  },
  /** Load XTTS into memory so the first Speak isn’t a cold-start stall. */
  voiceWarmup: {
    method: 'POST' as const,
    path: '/api/voice/warmup' as const,
    responses: {
      200: z.object({
        ok: z.boolean(),
        modelLoaded: z.boolean().optional(),
        device: z.string().optional(),
        message: z.string().optional(),
      }),
    },
  },
  /** Layered pronunciation: exceptions → G2P → passthrough */
  voicePrepareSpeakable: {
    method: 'POST' as const,
    path: '/api/voice/prepare-speakable' as const,
    input: z.object({
      childId: z.number().int().positive().optional(),
      text: z.string().min(1).max(500),
    }),
    responses: {
      200: z.object({
        speakable: z.string(),
        g2pTokens: z.array(z.string()),
        passthroughTokens: z.array(z.string()),
        overrideCount: z.number().int().nonnegative(),
      }),
    },
  },
  pronunciationOverrides: {
    list: {
      method: 'GET' as const,
      path: '/api/voice/pronunciation-overrides' as const,
      query: z.object({
        childId: z.coerce.number().int().positive().optional(),
      }).optional(),
    },
    upsert: {
      method: 'POST' as const,
      path: '/api/voice/pronunciation-overrides' as const,
      input: z.object({
        childId: z.number().int().positive(),
        term: z.string().min(1).max(80),
        spoken: z.string().min(1).max(200),
        category: z.enum(['medical', 'aac', 'medication', 'name', 'location', 'general']).optional(),
      }),
    },
    remove: {
      method: 'DELETE' as const,
      path: '/api/voice/pronunciation-overrides/:id' as const,
      query: z.object({
        childId: z.coerce.number().int().positive(),
      }),
    },
  },
  assessmentAnalyze: {
    method: 'POST' as const,
    path: '/api/assessment/analyze' as const,
    input: z.object({
      childId: z.coerce.number().int().positive().optional(),
      scaleAnswers: z.record(z.string(), z.number()),
      freeResponses: z.record(z.string(), z.string()),
    }),
    responses: {
      200: z.object({
        summary: z.string(),
        suggestedDomainScores: z.record(z.string(), z.number()).optional(),
        suggestedSupportLevel: z.number().optional(),
      }),
    },
  },
  instructional: {
    decisions: {
      method: "GET" as const,
      path: "/api/instructional/decisions" as const,
      query: z.object({
        childId: z.coerce.number().int().positive().optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
      }).optional(),
      responses: {
        200: z.array(instructionalDecisionRowSchema),
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
    reviewQueue: {
      method: "GET" as const,
      path: "/api/instructional/review-queue" as const,
      query: z.object({
        childId: z.coerce.number().int().positive().optional(),
      }).optional(),
      responses: {
        200: z.array(instructionalReviewQueueRowSchema),
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
    decideReview: {
      method: "POST" as const,
      path: "/api/instructional/review-queue/:id/decide" as const,
      input: z.object({
        status: z.enum(["approved", "edited", "declined", "contact_professional"]),
        note: z.string().max(500).optional(),
      }),
      responses: {
        200: instructionalReviewQueueRowSchema,
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
    candidates: {
      method: "POST" as const,
      path: "/api/instructional/candidates" as const,
      input: z.object({
        childId: z.number().int().positive().optional(),
        candidate: instructionalSafetyCandidateSchema,
        outcome: z.enum(["offered", "declined"]).optional(),
      }),
      responses: {
        201: instructionalSafetyDecisionSchema,
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
  },
  playComm: {
    draft: {
      method: "POST" as const,
      path: "/api/play-comm/messages/draft" as const,
      input: playCommDraftInputSchema,
      responses: {
        200: playCommDraftResponseSchema,
        201: playCommDraftResponseSchema,
        400: errorSchemas.validation,
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
    send: {
      method: "POST" as const,
      path: "/api/play-comm/messages/:id/send" as const,
      input: playCommSendInputSchema,
      responses: {
        200: playCommDraftResponseSchema,
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
        409: errorSchemas.validation,
      },
    },
    discardDraft: {
      method: "DELETE" as const,
      path: "/api/play-comm/messages/:id/draft" as const,
      responses: {
        204: z.void(),
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
        409: errorSchemas.validation,
      },
    },
    aacShadow: {
      method: "GET" as const,
      path: "/api/play-comm/aac/shadow" as const,
      query: playCommAacShadowQuerySchema,
      responses: {
        200: playCommAacShadowResponseSchema,
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
    aacExpansions: {
      method: "GET" as const,
      path: "/api/play-comm/aac/expansions" as const,
      query: playCommAacExpansionsQuerySchema,
      responses: {
        200: playCommHelpMeSayMoreResponseSchema,
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
    repairEvent: {
      method: "POST" as const,
      path: "/api/play-comm/events/repair" as const,
      input: repairActionUsedEventSchema,
      responses: {
        201: playCommEventAcceptedSchema,
        400: errorSchemas.validation,
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
    functionalSupportEvent: {
      method: "POST" as const,
      path: "/api/play-comm/events/functional-support" as const,
      input: functionalSupportEventSchema,
      responses: {
        201: playCommEventAcceptedSchema,
        400: errorSchemas.validation,
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
    listFunctionalSupportEvents: {
      method: "GET" as const,
      path: "/api/play-comm/events/functional-support" as const,
      query: playCommListFunctionalSupportEventsQuerySchema,
      responses: {
        200: playCommListFunctionalSupportEventsResponseSchema,
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
    partnerResponseEvent: {
      method: "POST" as const,
      path: "/api/play-comm/events/partner-response" as const,
      input: partnerResponseEventSchema,
      responses: {
        201: playCommEventAcceptedSchema,
        400: errorSchemas.validation,
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
    listSupportPlans: {
      method: "GET" as const,
      path: "/api/play-comm/support-plans/:childId" as const,
      responses: {
        200: playCommSupportPlanListResponseSchema,
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
    writeSupportPlan: {
      method: "POST" as const,
      path: "/api/play-comm/support-plans" as const,
      input: playCommSupportPlanWriteInputSchema,
      responses: {
        201: playCommSupportPlanWriteResponseSchema,
        400: errorSchemas.validation,
        403: errorSchemas.forbidden,
        404: errorSchemas.notFound,
      },
    },
  },
  email: {
    testInboxList: {
      method: 'GET' as const,
      path: '/api/email/test-inbox' as const,
      query: emailInboxListQuerySchema.optional(),
      responses: {
        200: emailInboxListResponseSchema,
      },
    },
    testInboxDetail: {
      method: 'GET' as const,
      path: '/api/email/test-inbox/:id' as const,
      query: emailInboxDetailQuerySchema.optional(),
      responses: {
        200: emailInboxDetailResponseSchema,
        404: errorSchemas.notFound,
        503: errorSchemas.internal,
      },
    },
  },
};

export const authApi = {
  signup: {
    path: '/api/auth/signup' as const,
    input: z.object({
      email: z.string().email(),
      password: passwordSchema,
      name: z.string().optional(),
      recaptchaToken: z.string().optional(),
      recaptchaV2Token: z.string().optional(),
    }),
  },
  login: {
    path: '/api/auth/login' as const,
    input: z.object({
      email: z.string().email(),
      password: z.string(),
      recaptchaToken: z.string().optional(),
      recaptchaV2Token: z.string().optional(),
    }),
  },
  logout: { path: '/api/auth/logout' as const },
  me: { path: '/api/auth/me' as const },
  updateProfile: {
    path: '/api/auth/me' as const,
    input: z.object({ name: z.string().min(1).max(200) }),
  },
  /** S3-3: deletes the signed-in account and everything keyed to it. Needs the password again. */
  deleteAccount: {
    method: 'DELETE' as const,
    path: '/api/auth/account' as const,
    input: z.object({ password: z.string().min(1).max(200) }),
  },
  changePassword: {
    path: '/api/auth/change-password' as const,
    input: z.object({
      currentPassword: z.string(),
      newPassword: passwordSchema,
    }),
  },
  forgotPassword: {
    path: '/api/auth/forgot-password' as const,
    input: z.object({ email: z.string().email(), recaptchaToken: z.string().optional() }),
  },
  verifyResetOtp: {
    path: '/api/auth/verify-reset-otp' as const,
    input: z.object({
      email: z.string().email(),
      otp: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your email'),
    }),
  },
  resetPassword: {
    path: '/api/auth/reset-password' as const,
    input: z.object({
      token: z.string().min(32),
      newPassword: passwordSchema,
    }),
  },
  listChildren: { path: '/api/children' as const },
  createChild: {
    path: '/api/children' as const,
    input: z.object({ name: z.string().min(1).max(200) }),
  },
};

export function buildUrl(path: string, params?: Record<string, string | number>): string {
  let url = path;
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (url.includes(`:${key}`)) {
        url = url.replace(`:${key}`, String(value));
      }
    });
  }
  return url;
}

export type ChildProfileResponse = z.infer<typeof api.childProfile.get.responses[200]>;
export type ChildProfileUpdateInput = z.infer<typeof api.childProfile.update.input>;
export type ScreenTimeStatusResponse = z.infer<typeof screenTimeStatusResponseSchema>;
export type ParentalControlsResponse = z.infer<typeof api.parentalControls.get.responses[200]>;
export type SessionLogListResponse = z.infer<typeof api.sessionLogs.list.responses[200]>;
export type SessionLogInput = z.infer<typeof api.sessionLogs.create.input>;
export type PromptsListResponse = z.infer<typeof api.prompts.list.responses[200]>;
export type SkillAssessmentResponse = z.infer<typeof api.skillAssessment.getLatest.responses[200]>;
export type SkillAssessmentInput = z.infer<typeof api.skillAssessment.submit.input>;
export type AssessmentAnalyzeInput = z.infer<typeof api.assessmentAnalyze.input>;
export type AssessmentAnalyzeResponse = z.infer<typeof api.assessmentAnalyze.responses[200]>;
export type CarePlanItemsListResponse = z.infer<typeof api.carePlanItems.list.responses[200]>;
export type CarePlanItemsReplaceInput = z.infer<typeof api.carePlanItems.replace.input>;
export type CarePlanItemsReplaceResponse = z.infer<typeof api.carePlanItems.replace.responses[201]>;
export type VoiceSpeakInput = z.infer<typeof voiceSpeakBodySchema>;
export type VoiceEnrollInput = z.infer<typeof voiceEnrollBodySchema>;
export type VerifyResetOtpInput = z.infer<typeof authApi.verifyResetOtp.input>;
export type VoiceAnalyticsEventInput = z.infer<typeof voiceAnalyticsEventIngestSchema>;
export type VoiceAnalyticsChildSummary = z.infer<typeof voiceAnalyticsChildSummarySchema>;
export type VoiceAnalyticsSystemHealth = z.infer<typeof voiceAnalyticsSystemHealthSchema>;
export type VoiceAnalyticsSummaryResponse = z.infer<typeof voiceAnalyticsSummarySchema>;
export type BehaviorPatternSummaryResponse = z.infer<typeof behaviorPatternSummarySchema>;
export type BehaviorRecommendationsResponse = z.infer<typeof behaviorRecommendationsSchema>;
export type LearnerJourneyResponse = LearnerJourneyResult;
export type LearnerProfileResponse = z.infer<typeof api.learnerProfile.get.responses[200]>;
export type LearnerProfileInput = z.infer<typeof api.learnerProfile.upsert.input>;
export type AdaptiveReadModelResponse = z.infer<typeof adaptiveReadModelSchema>;
export type AdaptiveApplyEventInput = z.infer<typeof api.adaptive.applyEvent.input>;
export type AdaptiveHistoryResponse = z.infer<typeof api.adaptive.listHistory.responses[200]>;
export type EmailInboxListResponse = z.infer<typeof emailInboxListResponseSchema>;
export type EmailInboxDetailResponse = z.infer<typeof emailInboxDetailResponseSchema>;
