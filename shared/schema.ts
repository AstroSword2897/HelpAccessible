import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  serial,
  integer,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import type {
  AdaptiveAuditEntry,
  AdaptiveStateSnapshot,
} from "./adaptive/snapshots";

export type SensoryPreferences = {
  sound: boolean;
  vibration: boolean;
  visualFeedback: boolean;
};

/** AAC core intents — keys for customizable icons/labels on the child tablet. */
export type CommunicationIntentKey = "need" | "distress" | "refusal" | "help";

/** How the tablet speaks AAC messages (neural clone is a future server integration). */
export type VoiceCloneTtsMode = "off" | "browser" | "server";

/**
 * Voice enrollment + TTS for the communication board (optional).
 * Reference audio is stored server-side; neural cloning is pluggable via `server` mode + env.
 */
export type CommunicationBoardVoiceSettings = {
  /** ISO timestamp when caregiver acknowledged consent to store voice data */
  caregiverConsentAt?: string;
  enrollmentStatus?: "none" | "uploaded";
  /** Path returned by API after upload (e.g. /api/communication/voice-sample) */
  referenceAudioUrl?: string | null;
  ttsMode?: VoiceCloneTtsMode;
  /** Spoken line when child uses “Speak” (defaults to card message) */
  speakPhraseByIntent?: Partial<Record<CommunicationIntentKey, string>>;
};

/**
 * Caregiver-configurable communication board (stored on child profile).
 * Icons are string ids from the app's preset list (validated server-side via normalization).
 */
export type CommunicationBoardSettings = {
  /** Preset icon id per intent (e.g. heart, life-buoy) */
  icons: Partial<Record<CommunicationIntentKey, string>>;
  /** Optional short label overrides (max length enforced in normalization) */
  labels?: Partial<Record<CommunicationIntentKey, string>>;
  /** Voice sample enrollment + TTS mode (see docs/VOICE.md) */
  voice?: CommunicationBoardVoiceSettings;
};

export type VoiceTelemetryPrivacyClass = "identity" | "behavioral" | "system";
export type VoiceTelemetryProvider = "browser" | "server" | "unknown";
export type VoiceUsageEventType =
  | "voice_sample_enrolled"
  | "voice_sample_removed"
  | "tts_requested"
  | "tts_succeeded"
  | "tts_failed"
  | "fallback_used";
export type VoiceSystemComponent = "client" | "routes" | "node_proxy" | "voice_service";
export type VoiceSystemEventType =
  | "request_completed"
  | "service_error"
  | "provider_unavailable"
  | "upstream_failed"
  | "consent_blocked"
  | "stream_failed";
export type VoiceUsageSummary = {
  sampleEnrolled: boolean;
  requestCount: number;
  successCount: number;
  failureCount: number;
  fallbackCount: number;
  providerCounts: Record<VoiceTelemetryProvider, number>;
  serverLatencyP50Ms: number | null;
  serverLatencyP95Ms: number | null;
  lastEventAt: Date | null;
};
export type VoiceSystemSummary = {
  requestCompletedCount: number;
  providerUnavailableCount: number;
  upstreamFailureCount: number;
  consentBlockedCount: number;
  streamFailedCount: number;
  serverLatencyP50Ms: number | null;
  serverLatencyP95Ms: number | null;
  lastEventAt: Date | null;
};

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    name: text("name").notNull().default("Caregiver"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => ({
    usersEmailIdx: index("idx_users_email").on(t.email),
  }),
);

export const sessions = pgTable(
  "sessions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => ({
    sessionsTokenUq: uniqueIndex("sessions_token_unique").on(t.token),
    sessionsTokenIdx: index("idx_sessions_token").on(t.token),
    sessionsUserIdIdx: index("idx_sessions_user_id").on(t.userId),
    sessionsExpiresAtIdx: index("idx_sessions_expires_at").on(t.expiresAt),
  }),
);

/** One-time tokens for forgot-password flow; only SHA-256 hash is stored. */
export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => ({
    passwordResetTokensUserIdIdx: index("idx_password_reset_tokens_user_id").on(t.userId),
  }),
);

/**
 * Short-lived email OTP for password reset (hashed only).
 * DB: timestamptz, CHECKs, indexes per common PostgreSQL conventions.
 */
export const passwordResetOtps = pgTable(
  "password_reset_otps",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    otpHash: text("otp_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    passwordResetOtpsUserIdIdx: index("idx_password_reset_otps_user_id").on(t.userId),
    passwordResetOtpsExpiresAtIdx: index("idx_password_reset_otps_expires_at").on(t.expiresAt),
    passwordResetOtpsAttemptsChk: check(
      "password_reset_otps_attempts_check",
      sql`${t.attempts} >= 0 AND ${t.attempts} <= 20`,
    ),
    passwordResetOtpsOtpHashChk: check(
      "password_reset_otps_otp_hash_check",
      sql`char_length(${t.otpHash}) = 64`,
    ),
  }),
);

export const childProfiles = pgTable(
  "child_profiles",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id),
    name: text("name").notNull(),
    avatar: text("avatar").notNull().default("default-avatar.png"),
    theme: text("theme").notNull().default("calm"),
    complexityLevel: integer("complexity_level").notNull().default(1),
    interfaceType: text("interface_type").notNull().default("hybrid"),
    sensoryPreferences: jsonb("sensory_preferences")
      .$type<SensoryPreferences>()
      .default({ sound: true, vibration: true, visualFeedback: true }),
    communicationBoard: jsonb("communication_board")
      .$type<CommunicationBoardSettings>()
      .default({ icons: {} }),
  },
  (t) => ({
    childProfilesUserIdIdx: index("idx_child_profiles_user_id").on(t.userId),
  }),
);

export const sessionLogs = pgTable(
  "session_logs",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    eventType: text("event_type").notNull(),
    details: text("details").notNull(),
    isCorrect: boolean("is_correct"),
    responseTimeMs: integer("response_time_ms"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => ({
    sessionLogsChildIdIdx: index("idx_session_logs_child_id").on(t.childId),
    sessionLogsCreatedAtIdx: index("idx_session_logs_created_at").on(t.createdAt),
  }),
);

export const voiceUsageEvents = pgTable(
  "voice_usage_events",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    privacyClass: text("privacy_class").$type<VoiceTelemetryPrivacyClass>().notNull().default("behavioral"),
    eventType: text("event_type").$type<VoiceUsageEventType>().notNull(),
    provider: text("provider").$type<VoiceTelemetryProvider>().notNull().default("unknown"),
    uiActionId: text("ui_action_id"),
    latencyMs: integer("latency_ms"),
    failureCode: text("failure_code"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    voiceUsageEventsChildIdIdx: index("idx_voice_usage_events_child_id").on(t.childId),
    voiceUsageEventsCreatedAtIdx: index("idx_voice_usage_events_created_at").on(t.createdAt),
    voiceUsageEventsEventTypeIdx: index("idx_voice_usage_events_event_type").on(t.eventType),
    voiceUsageEventsBehavioralChk: check(
      "voice_usage_events_privacy_class_check",
      sql`${t.privacyClass} = 'behavioral'`,
    ),
    voiceUsageEventsUiActionChk: check(
      "voice_usage_events_ui_action_id_check",
      sql`${t.uiActionId} IS NULL OR char_length(${t.uiActionId}) <= 64`,
    ),
    voiceUsageEventsFailureCodeChk: check(
      "voice_usage_events_failure_code_check",
      sql`${t.failureCode} IS NULL OR char_length(${t.failureCode}) <= 64`,
    ),
    voiceUsageEventsLatencyChk: check(
      "voice_usage_events_latency_check",
      sql`${t.latencyMs} IS NULL OR ${t.latencyMs} >= 0`,
    ),
  }),
);

export const voiceSystemEvents = pgTable(
  "voice_system_events",
  {
    id: serial("id").primaryKey(),
    privacyClass: text("privacy_class").$type<VoiceTelemetryPrivacyClass>().notNull().default("system"),
    component: text("component").$type<VoiceSystemComponent>().notNull(),
    eventType: text("event_type").$type<VoiceSystemEventType>().notNull(),
    provider: text("provider").$type<VoiceTelemetryProvider>().notNull().default("unknown"),
    latencyMs: integer("latency_ms"),
    statusCode: integer("status_code"),
    failureCode: text("failure_code"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    voiceSystemEventsCreatedAtIdx: index("idx_voice_system_events_created_at").on(t.createdAt),
    voiceSystemEventsEventTypeIdx: index("idx_voice_system_events_event_type").on(t.eventType),
    voiceSystemEventsComponentIdx: index("idx_voice_system_events_component").on(t.component),
    voiceSystemEventsSystemChk: check(
      "voice_system_events_privacy_class_check",
      sql`${t.privacyClass} = 'system'`,
    ),
    voiceSystemEventsFailureCodeChk: check(
      "voice_system_events_failure_code_check",
      sql`${t.failureCode} IS NULL OR char_length(${t.failureCode}) <= 64`,
    ),
    voiceSystemEventsLatencyChk: check(
      "voice_system_events_latency_check",
      sql`${t.latencyMs} IS NULL OR ${t.latencyMs} >= 0`,
    ),
    voiceSystemEventsStatusChk: check(
      "voice_system_events_status_code_check",
      sql`${t.statusCode} IS NULL OR (${t.statusCode} >= 100 AND ${t.statusCode} <= 599)`,
    ),
  }),
);

export const adaptiveStateSnapshots = pgTable(
  "adaptive_state_snapshots",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    sequenceNumber: integer("sequence_number").notNull(),
    snapshot: jsonb("snapshot").$type<AdaptiveStateSnapshot>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    adaptiveStateSnapshotsChildIdIdx: index("idx_adaptive_state_snapshots_child_id").on(t.childId),
    adaptiveStateSnapshotsCreatedAtIdx: index("idx_adaptive_state_snapshots_created_at").on(t.createdAt),
    adaptiveStateSnapshotsChildSeqUq: uniqueIndex("adaptive_state_snapshots_child_sequence_unique").on(
      t.childId,
      t.sequenceNumber,
    ),
    adaptiveStateSnapshotsSchemaChk: check(
      "adaptive_state_snapshots_schema_version_check",
      sql`${t.schemaVersion} >= 1`,
    ),
    adaptiveStateSnapshotsSequenceChk: check(
      "adaptive_state_snapshots_sequence_number_check",
      sql`${t.sequenceNumber} >= 0`,
    ),
  }),
);

export const adaptiveAuditEvents = pgTable(
  "adaptive_audit_events",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    sequenceNumber: integer("sequence_number").notNull(),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    audit: jsonb("audit").$type<AdaptiveAuditEntry>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    adaptiveAuditEventsChildIdIdx: index("idx_adaptive_audit_events_child_id").on(t.childId),
    adaptiveAuditEventsCreatedAtIdx: index("idx_adaptive_audit_events_created_at").on(t.createdAt),
    adaptiveAuditEventsSequenceIdx: index("idx_adaptive_audit_events_sequence_number").on(t.sequenceNumber),
    adaptiveAuditEventsEventIdIdx: index("idx_adaptive_audit_events_event_id").on(t.eventId),
    adaptiveAuditEventsSchemaChk: check(
      "adaptive_audit_events_schema_version_check",
      sql`${t.schemaVersion} >= 1`,
    ),
    adaptiveAuditEventsSequenceChk: check(
      "adaptive_audit_events_sequence_number_check",
      sql`${t.sequenceNumber} >= 0`,
    ),
    adaptiveAuditEventsEventIdChk: check(
      "adaptive_audit_events_event_id_check",
      sql`char_length(${t.eventId}) >= 8 AND char_length(${t.eventId}) <= 128`,
    ),
  }),
);

export const prompts = pgTable("prompts", {
  id: serial("id").primaryKey(),
  skillCategory: text("skill_category").notNull(),
  promptText: text("prompt_text").notNull(),
  options: jsonb("options").$type<string[]>().notNull(),
  expectedResponse: text("expected_response").notNull(),
  complexityLevel: integer("complexity_level").notNull().default(1),
  isActive: boolean("is_active").default(true),
});

export const insertUserSchema = createInsertSchema(users).omit({ id: true, createdAt: true });
export const insertSessionSchema = createInsertSchema(sessions).omit({ id: true, createdAt: true });
export const insertChildProfileSchema = createInsertSchema(childProfiles).omit({ id: true });
export const insertSessionLogSchema = createInsertSchema(sessionLogs).omit({ id: true, createdAt: true });
export const insertVoiceUsageEventSchema = createInsertSchema(voiceUsageEvents).omit({ id: true, createdAt: true });
export const insertVoiceSystemEventSchema = createInsertSchema(voiceSystemEvents).omit({ id: true, createdAt: true });
export const insertAdaptiveStateSnapshotSchema = createInsertSchema(adaptiveStateSnapshots).omit({ id: true, createdAt: true });
export const insertAdaptiveAuditEventSchema = createInsertSchema(adaptiveAuditEvents).omit({ id: true, createdAt: true });
export const insertPromptSchema = createInsertSchema(prompts).omit({ id: true });

export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type ChildProfile = typeof childProfiles.$inferSelect;
export type InsertChildProfile = z.infer<typeof insertChildProfileSchema>;
export type SessionLog = typeof sessionLogs.$inferSelect;
export type InsertSessionLog = z.infer<typeof insertSessionLogSchema>;
export type VoiceUsageEvent = typeof voiceUsageEvents.$inferSelect;
export type InsertVoiceUsageEvent = typeof voiceUsageEvents.$inferInsert;
export type VoiceSystemEvent = typeof voiceSystemEvents.$inferSelect;
export type InsertVoiceSystemEvent = typeof voiceSystemEvents.$inferInsert;
export type AdaptiveStateSnapshotRow = typeof adaptiveStateSnapshots.$inferSelect;
export type InsertAdaptiveStateSnapshotRow = typeof adaptiveStateSnapshots.$inferInsert;
export type AdaptiveAuditEventRow = typeof adaptiveAuditEvents.$inferSelect;
export type InsertAdaptiveAuditEventRow = typeof adaptiveAuditEvents.$inferInsert;
export type Prompt = typeof prompts.$inferSelect;
export type InsertPrompt = z.infer<typeof insertPromptSchema>;

export type UpdateChildProfileRequest = Partial<Omit<InsertChildProfile, "userId">>;

// ABA-aligned skill assessment: core + physical + advanced; support tier is descriptive
export type AssessmentDomainScores = {
  communication: number;
  social: number;
  adaptive: number;
  play: number;
  physical?: number;  // motor, sensory-motor
  advanced?: number; // executive function, academic readiness
};

export const skillAssessments = pgTable(
  "skill_assessments",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    domainScores: jsonb("domain_scores").$type<AssessmentDomainScores>().notNull(),
    supportLevel: integer("support_level").notNull(),
    recommendedComplexity: integer("recommended_complexity").notNull().default(1),
    freeResponseData: jsonb("free_response_data").$type<Record<string, string>>(),
    aiSummary: text("ai_summary"),
    completedAt: timestamp("completed_at").defaultNow(),
  },
  (t) => ({
    skillAssessmentsChildIdIdx: index("idx_skill_assessments_child_id").on(t.childId),
    skillAssessmentsCompletedAtIdx: index("idx_skill_assessments_completed_at").on(t.completedAt),
  }),
);

export const insertSkillAssessmentSchema = createInsertSchema(skillAssessments).omit({
  id: true,
  completedAt: true,
});

export type SkillAssessment = typeof skillAssessments.$inferSelect;
export type InsertSkillAssessment = z.infer<typeof insertSkillAssessmentSchema>;