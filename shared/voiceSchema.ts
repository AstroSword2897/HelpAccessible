/**
 * Shadow tables owned by the standalone voice domain.
 * Public tables remain the read source during the ADR 003 dual-write soak.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgSchema,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type {
  VoiceCloneTtsMode,
  VoiceSystemComponent,
  VoiceSystemEventType,
  VoiceTelemetryPrivacyClass,
  VoiceTelemetryProvider,
  VoiceTone,
  VoiceUsageEventType,
} from "./schema";
import type {
  PronunciationCategory,
  PronunciationSource,
} from "./pronunciation/types";

export const voicePgSchema = pgSchema("voice");

export const voiceEnrollments = voicePgSchema.table(
  "enrollments",
  {
    childId: integer("child_id").primaryKey(),
    caregiverConsentAt: timestamp("caregiver_consent_at", {
      withTimezone: true,
      mode: "date",
    }),
    enrollmentStatus: text("enrollment_status")
      .$type<"none" | "uploaded">()
      .notNull()
      .default("none"),
    referenceAudioUrl: text("reference_audio_url"),
    referenceObjectKey: text("reference_object_key"),
    ttsMode: text("tts_mode")
      .$type<VoiceCloneTtsMode>()
      .notNull()
      .default("browser"),
    enrollmentId: text("enrollment_id"),
    enrollmentClipCount: integer("enrollment_clip_count"),
    defaultTone: text("default_tone").$type<VoiceTone>(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    enrollmentIdIdx: index("voice_enrollments_enrollment_id_idx")
      .on(table.enrollmentId)
      .where(sql`${table.enrollmentId} IS NOT NULL`),
    statusIdx: index("voice_enrollments_status_idx").on(table.enrollmentStatus),
    enrollmentStatusCheck: check(
      "voice_enrollments_status_check",
      sql`${table.enrollmentStatus} IN ('none', 'uploaded')`,
    ),
    ttsModeCheck: check(
      "voice_enrollments_tts_mode_check",
      sql`${table.ttsMode} IN ('off', 'browser', 'server')`,
    ),
    clipCountCheck: check(
      "voice_enrollments_clip_count_check",
      sql`${table.enrollmentClipCount} IS NULL OR ${table.enrollmentClipCount} BETWEEN 1 AND 12`,
    ),
    defaultToneCheck: check(
      "voice_enrollments_default_tone_check",
      sql`${table.defaultTone} IS NULL OR ${table.defaultTone} IN ('neutral', 'happy', 'calm', 'serious', 'excited', 'whisper', 'warm', 'playful')`,
    ),
    objectKeyCheck: check(
      "voice_enrollments_object_key_check",
      sql`${table.referenceObjectKey} IS NULL OR ${table.referenceObjectKey} LIKE 'voice/voice-samples/%'`,
    ),
  }),
);

export const voiceUsageEventsShadow = voicePgSchema.table(
  "voice_usage_events",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    privacyClass: text("privacy_class")
      .$type<VoiceTelemetryPrivacyClass>()
      .notNull()
      .default("behavioral"),
    eventType: text("event_type").$type<VoiceUsageEventType>().notNull(),
    provider: text("provider")
      .$type<VoiceTelemetryProvider>()
      .notNull()
      .default("unknown"),
    uiActionId: text("ui_action_id"),
    latencyMs: integer("latency_ms"),
    failureCode: text("failure_code"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    childIdIdx: index("voice_usage_events_child_id_idx").on(table.childId),
    createdAtIdx: index("voice_usage_events_created_at_idx").on(table.createdAt),
    eventTypeIdx: index("voice_usage_events_event_type_idx").on(table.eventType),
    privacyCheck: check(
      "voice_usage_events_privacy_check",
      sql`${table.privacyClass} = 'behavioral'`,
    ),
    uiActionIdLengthCheck: check(
      "voice_usage_events_ui_action_id_length_check",
      sql`${table.uiActionId} IS NULL OR char_length(${table.uiActionId}) <= 64`,
    ),
    failureCodeLengthCheck: check(
      "voice_usage_events_failure_code_length_check",
      sql`${table.failureCode} IS NULL OR char_length(${table.failureCode}) <= 64`,
    ),
    latencyCheck: check(
      "voice_usage_events_latency_check",
      sql`${table.latencyMs} IS NULL OR ${table.latencyMs} >= 0`,
    ),
  }),
);

export const voiceSystemEventsShadow = voicePgSchema.table(
  "voice_system_events",
  {
    id: serial("id").primaryKey(),
    privacyClass: text("privacy_class")
      .$type<VoiceTelemetryPrivacyClass>()
      .notNull()
      .default("system"),
    component: text("component").$type<VoiceSystemComponent>().notNull(),
    eventType: text("event_type").$type<VoiceSystemEventType>().notNull(),
    provider: text("provider")
      .$type<VoiceTelemetryProvider>()
      .notNull()
      .default("unknown"),
    latencyMs: integer("latency_ms"),
    statusCode: integer("status_code"),
    failureCode: text("failure_code"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    createdAtIdx: index("voice_system_events_created_at_idx").on(table.createdAt),
    eventTypeIdx: index("voice_system_events_event_type_idx").on(table.eventType),
    componentIdx: index("voice_system_events_component_idx").on(table.component),
    privacyCheck: check(
      "voice_system_events_privacy_check",
      sql`${table.privacyClass} = 'system'`,
    ),
    failureCodeLengthCheck: check(
      "voice_system_events_failure_code_length_check",
      sql`${table.failureCode} IS NULL OR char_length(${table.failureCode}) <= 64`,
    ),
    latencyCheck: check(
      "voice_system_events_latency_check",
      sql`${table.latencyMs} IS NULL OR ${table.latencyMs} >= 0`,
    ),
    statusCodeCheck: check(
      "voice_system_events_status_code_check",
      sql`${table.statusCode} IS NULL OR ${table.statusCode} BETWEEN 100 AND 599`,
    ),
  }),
);

export const voicePronunciationOverrides = voicePgSchema.table(
  "pronunciation_overrides",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id"),
    term: text("term").notNull(),
    spoken: text("spoken").notNull(),
    category: text("category")
      .$type<PronunciationCategory>()
      .notNull()
      .default("general"),
    verified: boolean("verified").notNull().default(false),
    source: text("source")
      .$type<PronunciationSource>()
      .notNull()
      .default("caregiver"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    globalTermUnique: uniqueIndex("voice_pronunciation_global_term_uidx")
      .on(sql`lower(${table.term})`)
      .where(sql`${table.childId} IS NULL`),
    childTermUnique: uniqueIndex("voice_pronunciation_child_term_uidx")
      .on(table.childId, sql`lower(${table.term})`)
      .where(sql`${table.childId} IS NOT NULL`),
    childIdIdx: index("voice_pronunciation_child_id_idx").on(table.childId),
    categoryIdx: index("voice_pronunciation_category_idx").on(table.category),
    categoryCheck: check(
      "voice_pronunciation_category_check",
      sql`${table.category} IN ('medical', 'aac', 'medication', 'name', 'location', 'general')`,
    ),
    sourceCheck: check(
      "voice_pronunciation_source_check",
      sql`${table.source} IN ('seed', 'caregiver', 'g2p_cache')`,
    ),
  }),
);

export type VoiceEnrollmentRow = typeof voiceEnrollments.$inferSelect;
export type InsertVoiceEnrollment = typeof voiceEnrollments.$inferInsert;
