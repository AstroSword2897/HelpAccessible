import { sql } from "drizzle-orm";
import {
  bigint,
  pgTable,
  text,
  serial,
  integer,
  boolean,
  timestamp,
  date,
  jsonb,
  index,
  uniqueIndex,
  check,
  primaryKey,
  uuid,
  customType,
  doublePrecision,
  foreignKey,
  unique,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import type {
  AdaptiveAuditEntry,
  AdaptiveStateSnapshot,
} from "./adaptive/snapshots";
import type { InstructionalSafetyDecision } from "./instructional-safety/decision";
import type { InstructionalSupport } from "./instructional-safety/instructionalSupport";
import type {
  CommunicationModality,
  CommunicationOutputMode,
  MessageSegment,
} from "./learn-and-play/play-comm/types";
import { DOMAIN_IDS, SUBDOMAIN_IDS, type DomainId, type SubdomainId } from "./learn-and-play/taxonomy";
import { LAP_THEME_IDS, type LapThemeId } from "./learn-and-play/themeRegistry";
import { CUSTOMIZATION_OPTION_IDS } from "./learn-and-play/worldCustomization";
import { communicationModalitySchema } from "./learn-and-play/play-comm/schemas";
import type { FunctionalSupportContext } from "./learn-and-play/play-comm/functionalSupport/contexts";
import type { FunctionalSupportResponse } from "./learn-and-play/play-comm/functionalSupport/planSchema";
import { DEFAULT_INSTRUCTIONAL_SUPPORT } from "./instructional-safety/instructionalSupport";
import {
  buildSessionsColumns,
  buildTherapistChildLinksColumns,
  buildTherapistInvitesColumns,
  buildUsersColumns,
} from "./identityTableColumns";

export type SensoryPreferences = {
  sound: boolean;
  vibration: boolean;
  visualFeedback: boolean;
};

/** Per-child screen-time config (rarely changes); actual usage counters live in childScreenTimeUsage. */
export type ScreenTimeSettings = {
  enabled: boolean;
  dailyLimitMinutes: number | null;
  /** "HH:MM" 24h, server wall-clock. Both set or both null. */
  windowStart: string | null;
  windowEnd: string | null;
};

export const DEFAULT_SCREEN_TIME_SETTINGS: ScreenTimeSettings = {
  enabled: false,
  dailyLimitMinutes: null,
  windowStart: null,
  windowEnd: null,
};

/** AAC core intents — keys for customizable icons/labels on the child tablet. */
export type CommunicationIntentKey = "need" | "distress" | "refusal" | "help";

/** How the tablet speaks AAC messages (neural clone is a future server integration). */
export type VoiceCloneTtsMode = "off" | "browser" | "server";

/** Named tone presets for neural TTS — map to temperature + speed in the voice service. */
export type VoiceTone =
  | "neutral"
  | "happy"
  | "calm"
  | "serious"
  | "excited"
  | "whisper"
  | "warm"
  | "playful";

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
  /** Number of phrases recorded during guided enrollment */
  enrollmentClipCount?: number;
  /** Active tone preset for server TTS */
  defaultTone?: VoiceTone;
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
  /** AAC board pack ids enabled for this child (see shared/communicationBoards) */
  enabledBoardIds?: string[];
  /** Last-selected board on the child tablet */
  activeBoardId?: string;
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
export type MailProvider = "mailgun";
export type MailConnectionStatus = "active" | "misconfigured" | "disabled";
export type MailboxRole = "test_inbox" | "support" | "inbound";
export type MailboxVisibilityScope = "global" | "user";
export type MailSyncStatus = "idle" | "success" | "error";
export type MailMessageDirection = "inbound" | "outbound";

export const userRoleSchema = z.enum(["caregiver", "therapist"]);
export type UserRole = z.infer<typeof userRoleSchema>;

/** A new child's tablet theme (owner decision 2026-10-28: Playful; was Calm). Saved choices are never changed. */
export const DEFAULT_CHILD_THEME = "playful";

export const users = pgTable(
  "users",
  buildUsersColumns(),
  (t) => ({
    usersEmailIdx: index("idx_users_email").on(t.email),
    usersRoleIdx: index("idx_users_role").on(t.role),
  }),
);

const publicSessionCols = buildSessionsColumns();

export const sessions = pgTable(
  "sessions",
  {
    id: publicSessionCols.id,
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    token: publicSessionCols.token,
    expiresAt: publicSessionCols.expiresAt,
    createdAt: publicSessionCols.createdAt,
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

/**
 * One row per caregiver — PIN gate for leaving the child tablet. Not per-child: a PIN
 * protects exiting any of that caregiver's children's tablets, same shape as the
 * userId-keyed, attempt-tracked passwordResetOtps table above.
 */
export const parentalControls = pgTable(
  "parental_controls",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    pinHash: text("pin_hash"),
    pinLockEnabled: boolean("pin_lock_enabled").notNull().default(false),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true, mode: "date" }),
    // PIN-1 (migration 092): the emailed "forgot PIN" code, stored only as a SHA-256 hash; single use.
    pinResetCodeHash: text("pin_reset_code_hash"),
    pinResetExpiresAt: timestamp("pin_reset_expires_at", { withTimezone: true, mode: "date" }),
    pinResetAttempts: integer("pin_reset_attempts").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    parentalControlsUserIdUq: uniqueIndex("parental_controls_user_id_unique").on(t.userId),
    parentalControlsFailedAttemptsChk: check(
      "parental_controls_failed_attempts_check",
      sql`${t.failedAttempts} >= 0 AND ${t.failedAttempts} <= 20`,
    ),
    parentalControlsPinResetAttemptsChk: check(
      "parental_controls_pin_reset_attempts_check",
      sql`${t.pinResetAttempts} >= 0 AND ${t.pinResetAttempts} <= 20`,
    ),
    parentalControlsPinResetPairChk: check(
      "parental_controls_pin_reset_pair_check",
      sql`(${t.pinResetCodeHash} IS NULL) = (${t.pinResetExpiresAt} IS NULL)`,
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
    theme: text("theme").notNull().default(DEFAULT_CHILD_THEME),
    complexityLevel: integer("complexity_level").notNull().default(1),
    interfaceType: text("interface_type").notNull().default("hybrid"),
    sensoryPreferences: jsonb("sensory_preferences")
      .$type<SensoryPreferences>()
      .default({ sound: true, vibration: true, visualFeedback: true }),
    communicationBoard: jsonb("communication_board")
      .$type<CommunicationBoardSettings>()
      .default({ icons: {} }),
    instructionalSupport: jsonb("instructional_support")
      .$type<InstructionalSupport>()
      .default(DEFAULT_INSTRUCTIONAL_SUPPORT),
    instructionalPilotOptIn: boolean("instructional_pilot_opt_in").notNull().default(false),
    screenTimeSettings: jsonb("screen_time_settings")
      .$type<ScreenTimeSettings>()
      .default(DEFAULT_SCREEN_TIME_SETTINGS),
    /**
     * Server-authoritative per-child Playtime kill switch (AU-PLAY-01). Defaults true (no
     * regression for existing children). Deliberately NOT exposed through the generic
     * PUT /api/child-profile input (see api.childProfile.update.input in shared/routes.ts) —
     * a caregiver-facing toggle is a separate, narrower endpoint (AU-PLAY-02).
     */
    playtimeEnabled: boolean("playtime_enabled").notNull().default(true),
    /** Optional; required before age_based retention purge can be authorized. */
    dateOfBirth: date("date_of_birth"),
    /** Bumped on ABC/tablet/completion/profile/care-plan mutations for pipeline cache identity. */
    behaviorDataRevision: bigint("behavior_data_revision", { mode: "number" }).notNull().default(0),
    /** D-1: when the caregiver named this child and acknowledged responsibility. Server-set only (migration 083). */
    setupAcknowledgedAt: timestamp("setup_acknowledged_at", { withTimezone: true }),
  },
  (t) => ({
    childProfilesUserIdIdx: index("idx_child_profiles_user_id").on(t.userId),
  }),
);

/**
 * One row per child — current Playtime session lifecycle (AU-PLAY-01). A singleton per
 * child (like parentalControls is per caregiver), not calendar-bucketed. The FSM decision
 * (shared/learn-and-play/playtimeSession.ts) happens in the route; this table only persists
 * whatever state the route already validated.
 */
export const playtimeSessions = pgTable(
  "playtime_sessions",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull().references(() => childProfiles.id, { onDelete: "cascade" }),
    state: text("state").notNull().default("LOCKED"),
    endReason: text("end_reason"),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true, mode: "date" }),
    endedAt: timestamp("ended_at", { withTimezone: true, mode: "date" }),
    // Required activities snapshotted at session start, and which of them a trial has completed
    // since (AU-PLAY-02; migration 070). Completion counts regardless of correctness.
    requiredSubdomainIds: jsonb("required_subdomain_ids").$type<string[]>().notNull().default([]),
    completedRequiredSubdomainIds: jsonb("completed_required_subdomain_ids")
      .$type<string[]>()
      .notNull()
      .default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    playtimeSessionsChildIdUq: uniqueIndex("playtime_sessions_child_id_unique").on(t.childId),
    playtimeSessionsStateChk: check(
      "playtime_sessions_state_check",
      sql`${t.state} IN ('LOCKED','AVAILABLE','STARTING','ACTIVE','ENDING','COMPLETED')`,
    ),
    playtimeSessionsEndReasonChk: check(
      "playtime_sessions_end_reason_check",
      sql`${t.endReason} IS NULL OR ${t.endReason} IN ('completion','abandonment','timeout','predictable_ending','flag_disabled')`,
    ),
  }),
);

/**
 * One row per active session/device (AU-PLAY-01), not per child or per account — a caregiver
 * checking the dashboard from a different device must not be locked out while the tablet is
 * mid-Playtime. Keyed by a hash of the session cookie token (same hashToken() used for the
 * session-store key itself, server/security/token.ts), never the raw token.
 */
export const childModeLocks = pgTable(
  "child_mode_locks",
  {
    id: serial("id").primaryKey(),
    tokenHash: text("token_hash").notNull(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    childId: integer("child_id").notNull().references(() => childProfiles.id, { onDelete: "cascade" }),
    enteredAt: timestamp("entered_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    childModeLocksTokenHashUq: uniqueIndex("child_mode_locks_token_hash_unique").on(t.tokenHash),
  }),
);

/**
 * Caregiver-authoritative Playtime configuration (AU-PLAY-02) — one row per child, mirroring
 * playtimeSessions' singleton-by-unique-index shape. Read/written only through
 * registerPlaytimeSettingsRoutes.ts, which requires caregiver-write access and is blocked
 * entirely for child-mode sessions by the childModeGate allowlist.
 */
/**
 * One-shot data migrations (e.g. 070's '[]' -> NULL conversion) record a row here so re-running
 * every migration file never repeats them. Declared here so `drizzle-kit push` keeps the table.
 */
export const dataMigrationMarkers = pgTable("data_migration_markers", {
  name: text("name").primaryKey(),
  appliedAt: timestamp("applied_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
});

/** Audit of migration 070: one row per allowed-list column converted from '[]' to NULL. */
export const playtimeSettings070Audit = pgTable("playtime_settings_070_audit", {
  id: serial("id").primaryKey(),
  childId: integer("child_id").notNull(),
  columnName: text("column_name").notNull(),
  oldValue: jsonb("old_value").notNull(),
  convertedAt: timestamp("converted_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
});

export const playtimeSettings = pgTable(
  "playtime_settings",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull().references(() => childProfiles.id, { onDelete: "cascade" }),
    // null = all allowed, [] = nothing allowed (AU-PLAY-02; migration 070).
    allowedWorldIds: jsonb("allowed_world_ids").$type<LapThemeId[] | null>(),
    allowedDomainIds: jsonb("allowed_domain_ids").$type<DomainId[] | null>(),
    sessionDurationMinutes: integer("session_duration_minutes"),
    sensoryIntensity: text("sensory_intensity").notNull().default("standard"),
    reducedMotion: boolean("reduced_motion").notNull().default(false),
    soundEnabled: boolean("sound_enabled").notNull().default(true),
    allowedCommunicationModalities: jsonb("allowed_communication_modalities")
      .$type<CommunicationModality[]>()
      .notNull(),
    requiredSubdomainIds: jsonb("required_subdomain_ids").$type<SubdomainId[]>().notNull().default([]),
    // AU-PLAY-05. Off by default: no child-made choice is stored until a caregiver opts in.
    customizationEnabled: boolean("customization_enabled").notNull().default(false),
    allowedCustomizationIds: jsonb("allowed_customization_ids").$type<string[] | null>(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    playtimeSettingsChildIdUq: uniqueIndex("playtime_settings_child_id_unique").on(t.childId),
    playtimeSettingsSensoryIntensityChk: check(
      "playtime_settings_sensory_intensity_check",
      sql`${t.sensoryIntensity} IN ('calm','standard','high')`,
    ),
  }),
);

/**
 * Per-child, per-day usage counters for screen-time limits. Kept separate from
 * childProfiles (config) because a heartbeat tick every ~30s would otherwise churn
 * behaviorDataRevision/adaptive-baseline reconcile on every write.
 */
export const childScreenTimeUsage = pgTable(
  "child_screen_time_usage",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull().references(() => childProfiles.id, { onDelete: "cascade" }),
    usageDate: date("usage_date").notNull(),
    activeMinutes: integer("active_minutes").notNull().default(0),
    extraMinutesGranted: integer("extra_minutes_granted").notNull().default(0),
    lockedOutAt: timestamp("locked_out_at", { withTimezone: true, mode: "date" }),
    /** Caregiver-granted unlock (quiet time and daily limit) until this instant — migration 069. */
    overrideUntil: timestamp("override_until", { withTimezone: true, mode: "date" }),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    childScreenTimeUsageChildDateUq: uniqueIndex("child_screen_time_usage_child_date_unique").on(
      t.childId,
      t.usageDate,
    ),
    childScreenTimeUsageChildIdIdx: index("idx_child_screen_time_usage_child_id").on(t.childId),
    childScreenTimeUsageActiveMinutesChk: check(
      "child_screen_time_usage_active_minutes_check",
      sql`${t.activeMinutes} >= 0`,
    ),
    childScreenTimeUsageExtraMinutesChk: check(
      "child_screen_time_usage_extra_minutes_check",
      sql`${t.extraMinutesGranted} >= 0`,
    ),
  }),
);

/** Layered TTS exceptions — global (child_id null) or per-child caregiver corrections. */
export const pronunciationOverrides = pgTable(
  "pronunciation_overrides",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").references(() => childProfiles.id, { onDelete: "cascade" }),
    term: text("term").notNull(),
    spoken: text("spoken").notNull(),
    category: text("category").notNull().default("general"),
    verified: boolean("verified").notNull().default(false),
    source: text("source").notNull().default("caregiver"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pronunciationOverridesChildIdIdx: index("pronunciation_overrides_child_id_idx").on(t.childId),
    pronunciationOverridesCategoryIdx: index("pronunciation_overrides_category_idx").on(t.category),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    pronunciationOverridesCategoryCheck: check("pronunciation_overrides_category_check", sql`${t.category} IN ('medical', 'aac', 'medication', 'name', 'location', 'general')`),
    pronunciationOverridesSourceCheck: check("pronunciation_overrides_source_check", sql`${t.source} IN ('seed', 'caregiver', 'g2p_cache')`),
  }),
);

const tileIconBytes = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) => Buffer.from(value),
  fromDriver: (value) => new Uint8Array(value),
});

/** V1-9 (migration 093): a caregiver's own JPEG (≤ 50 KB) for a phrase tile; one per child and tile. */
export const childTileIcons = pgTable(
  "child_tile_icons",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull().references(() => childProfiles.id, { onDelete: "cascade" }),
    tileId: text("tile_id").notNull(),
    mime: text("mime").notNull().default("image/jpeg"),
    image: tileIconBytes("image").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    sha256: text("sha256").notNull(),
    /** V1-15 (docs/backlog/V1-15-typed-tiles.md): set only for a typed tile (`custom-…` id), both or neither. */
    boardId: text("board_id"),
    words: text("words"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    childTileIconsChildTileUniq: uniqueIndex("child_tile_icons_child_tile_uniq").on(t.childId, t.tileId),
    childTileIconsChildIdIdx: index("child_tile_icons_child_id_idx").on(t.childId),
  }),
);
export type ChildTileIconRow = typeof childTileIcons.$inferSelect;

/**
 * Server-only key to a child's voice model in the voice service (VERIFY-2). Never returned by or
 * accepted from any API route; read only to request a single-use handle per speak request.
 */
export const voiceEnrollments = pgTable(
  "voice_enrollments",
  {
    childId: integer("child_id")
      .primaryKey()
      .references(() => childProfiles.id, { onDelete: "cascade" }),
    enrollmentId: text("enrollment_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    voiceEnrollmentsIdFormatChk: check("voice_enrollments_enrollment_id_format", sql`${t.enrollmentId} ~ '^[0-9a-f]{64}$'`),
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
    /** Structured dual-write body; details remains for legacy clients. */
    payload: jsonb("payload").$type<Record<string, unknown> | null>(),
    payloadSchemaVersion: integer("payload_schema_version").notNull().default(1),
    createdAt: timestamp("created_at").defaultNow(),
    /** Prefer this timestamptz companion for filters/serialization (migration 041). */
    createdAtTz: timestamp("created_at_tz", { withTimezone: true, mode: "date" }),
  },
  (t) => ({
    sessionLogsChildIdIdx: index("idx_session_logs_child_id").on(t.childId),
    sessionLogsCreatedAtIdx: index("idx_session_logs_created_at").on(t.createdAt),
    sessionLogsChildCreatedTzIdx: index("idx_session_logs_child_created_tz").on(t.childId, t.createdAtTz),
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
    /** Device-generated id; a re-sent event with the same (childId, clientEventId) is ignored (migration 072). */
    clientEventId: text("client_event_id"),
    /** When the event happened on the device; createdAt is when the server received it. */
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    voiceUsageEventsChildClientEventUq: uniqueIndex("voice_usage_events_child_client_event_unique")
      .on(t.childId, t.clientEventId)
      .where(sql`${t.clientEventId} IS NOT NULL`),
    voiceUsageEventsClientEventIdChk: check(
      "voice_usage_events_client_event_id_check",
      sql`${t.clientEventId} IS NULL OR char_length(${t.clientEventId}) <= 64`,
    ),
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

export const emailDeliveries = pgTable(
  "email_deliveries",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(),
    provider: text("provider").notNull().default("mailgun"),
    recipient: text("recipient").notNull(),
    subject: text("subject").notNull(),
    providerMessageId: text("provider_message_id"),
    status: text("status").notNull().default("queued"),
    failureReason: text("failure_reason"),
    accepted: jsonb("accepted").$type<string[]>().notNull().default([]),
    rejected: jsonb("rejected").$type<string[]>().notNull().default([]),
    detail: text("detail"),
    latestEventAt: timestamp("latest_event_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    emailDeliveriesUserIdIdx: index("idx_email_deliveries_user_id").on(t.userId),
    emailDeliveriesProviderMessageIdIdx: index("idx_email_deliveries_provider_message_id").on(t.providerMessageId),
    emailDeliveriesCreatedAtIdx: index("idx_email_deliveries_created_at").on(t.createdAt),
  }),
);

export const emailDeliveryEvents = pgTable(
  "email_delivery_events",
  {
    id: serial("id").primaryKey(),
    deliveryId: integer("delivery_id").references(() => emailDeliveries.id, { onDelete: "set null" }),
    provider: text("provider").notNull().default("mailgun"),
    providerEventId: text("provider_event_id").notNull(),
    providerMessageId: text("provider_message_id"),
    eventType: text("event_type").notNull(),
    recipient: text("recipient"),
    severity: text("severity"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    emailDeliveryEventsProviderEventUq: uniqueIndex("email_delivery_events_provider_event_unique").on(
      t.providerEventId,
    ),
    emailDeliveryEventsDeliveryIdIdx: index("idx_email_delivery_events_delivery_id").on(t.deliveryId),
    emailDeliveryEventsProviderMessageIdIdx: index("idx_email_delivery_events_provider_message_id").on(
      t.providerMessageId,
    ),
    emailDeliveryEventsOccurredAtIdx: index("idx_email_delivery_events_occurred_at").on(t.occurredAt),
  }),
);

export const mailProviderConnections = pgTable(
  "mail_provider_connections",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    provider: text("provider").$type<MailProvider>().notNull().default("mailgun"),
    displayName: text("display_name").notNull(),
    externalId: text("external_id"),
    mailboxAddress: text("mailbox_address"),
    inboundWebhookPath: text("inbound_webhook_path"),
    status: text("status").$type<MailConnectionStatus>().notNull().default("active"),
    visibilityScope: text("visibility_scope").$type<MailboxVisibilityScope>().notNull().default("global"),
    config: jsonb("config").$type<Record<string, unknown>>(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true, mode: "date" }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    mailProviderConnectionsProviderMailboxUq: uniqueIndex("mail_provider_connections_provider_mailbox_unique").on(
      t.provider,
      t.mailboxAddress,
    ),
    mailProviderConnectionsUserIdIdx: index("idx_mail_provider_connections_user_id").on(t.userId),
    mailProviderConnectionsStatusIdx: index("idx_mail_provider_connections_status").on(t.status),
  }),
);

export const mailboxes = pgTable(
  "mailboxes",
  {
    id: serial("id").primaryKey(),
    connectionId: integer("connection_id")
      .notNull()
      .references(() => mailProviderConnections.id, { onDelete: "cascade" }),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    role: text("role").$type<MailboxRole>().notNull().default("test_inbox"),
    providerMailboxId: text("provider_mailbox_id"),
    address: text("address").notNull(),
    displayName: text("display_name"),
    visibilityScope: text("visibility_scope").$type<MailboxVisibilityScope>().notNull().default("global"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    mailboxesConnectionAddressUq: uniqueIndex("mailboxes_connection_address_unique").on(
      t.connectionId,
      t.address,
    ),
    mailboxesUserIdIdx: index("idx_mailboxes_user_id").on(t.userId),
    mailboxesRoleIdx: index("idx_mailboxes_role").on(t.role),
  }),
);

export const mailSyncCursors = pgTable(
  "mail_sync_cursors",
  {
    id: serial("id").primaryKey(),
    connectionId: integer("connection_id")
      .notNull()
      .references(() => mailProviderConnections.id, { onDelete: "cascade" }),
    mailboxId: integer("mailbox_id").references(() => mailboxes.id, { onDelete: "cascade" }),
    cursorType: text("cursor_type").notNull(),
    cursorValue: text("cursor_value"),
    syncStatus: text("sync_status").$type<MailSyncStatus>().notNull().default("idle"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true, mode: "date" }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    mailSyncCursorsConnectionTypeUq: uniqueIndex("mail_sync_cursors_connection_type_unique").on(
      t.connectionId,
      t.cursorType,
    ),
    mailSyncCursorsMailboxIdx: index("idx_mail_sync_cursors_mailbox_id").on(t.mailboxId),
  }),
);

export const mailMessages = pgTable(
  "mail_messages",
  {
    id: serial("id").primaryKey(),
    connectionId: integer("connection_id")
      .notNull()
      .references(() => mailProviderConnections.id, { onDelete: "cascade" }),
    mailboxId: integer("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    provider: text("provider").$type<MailProvider>().notNull().default("mailgun"),
    direction: text("direction").$type<MailMessageDirection>().notNull().default("inbound"),
    providerEventId: text("provider_event_id"),
    providerMessageId: text("provider_message_id"),
    sourceMessageUrl: text("source_message_url"),
    subject: text("subject"),
    sender: text("sender"),
    fromHeader: text("from_header"),
    recipient: text("recipient").notNull(),
    headers: jsonb("headers").$type<Record<string, unknown>>(),
    bodyPlain: text("body_plain"),
    bodyHtml: text("body_html"),
    strippedText: text("stripped_text"),
    rawBlobKey: text("raw_blob_key"),
    normalizedBlobKey: text("normalized_blob_key"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    receivedAt: timestamp("received_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    mailMessagesProviderEventUq: uniqueIndex("mail_messages_provider_event_unique").on(t.providerEventId),
    mailMessagesSourceUrlUq: uniqueIndex("mail_messages_source_url_unique").on(t.sourceMessageUrl),
    mailMessagesMailboxIdx: index("idx_mail_messages_mailbox_id").on(t.mailboxId),
    mailMessagesProviderMessageIdx: index("idx_mail_messages_provider_message_id").on(t.providerMessageId),
    mailMessagesReceivedAtIdx: index("idx_mail_messages_received_at").on(t.receivedAt),
  }),
);

export const mailAttachments = pgTable(
  "mail_attachments",
  {
    id: serial("id").primaryKey(),
    messageId: integer("message_id")
      .notNull()
      .references(() => mailMessages.id, { onDelete: "cascade" }),
    fileName: text("file_name"),
    contentType: text("content_type"),
    sizeBytes: integer("size_bytes"),
    contentId: text("content_id"),
    blobKey: text("blob_key"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    mailAttachmentsMessageIdx: index("idx_mail_attachments_message_id").on(t.messageId),
    mailAttachmentsContentIdIdx: index("idx_mail_attachments_content_id").on(t.contentId),
  }),
);

export const emailInboxMessages = pgTable(
  "email_inbox_messages",
  {
    id: serial("id").primaryKey(),
    provider: text("provider").notNull().default("mailgun"),
    recipient: text("recipient").notNull(),
    sender: text("sender"),
    fromHeader: text("from_header"),
    subject: text("subject"),
    bodyPlain: text("body_plain"),
    bodyHtml: text("body_html"),
    strippedText: text("stripped_text"),
    providerMessageId: text("provider_message_id"),
    storedEventId: text("stored_event_id"),
    messageUrl: text("message_url").notNull(),
    headers: jsonb("headers").$type<Record<string, unknown>>(),
    attachments: jsonb("attachments").$type<Record<string, unknown>[]>(),
    receivedAt: timestamp("received_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    emailInboxMessagesMessageUrlUq: uniqueIndex("email_inbox_messages_message_url_unique").on(t.messageUrl),
    emailInboxMessagesStoredEventIdIdx: index("idx_email_inbox_messages_stored_event_id").on(t.storedEventId),
    emailInboxMessagesRecipientIdx: index("idx_email_inbox_messages_recipient").on(t.recipient),
    emailInboxMessagesReceivedAtIdx: index("idx_email_inbox_messages_received_at").on(t.receivedAt),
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
    adaptiveAuditEventsEventIdUq: uniqueIndex("adaptive_audit_events_event_id_unique").on(t.eventId),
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

/** Narrow append-only adaptive event log (dual-write with legacy audit/snapshots). */
export const adaptiveEvents = pgTable(
  "adaptive_events",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    sequenceNumber: integer("sequence_number").notNull(),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    origin: text("origin").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    serverTimestampMs: bigint("server_timestamp_ms", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    adaptiveEventsChildSeqUq: uniqueIndex("adaptive_events_child_sequence_unique").on(
      t.childId,
      t.sequenceNumber,
    ),
    adaptiveEventsEventIdUq: uniqueIndex("adaptive_events_event_id_unique").on(t.eventId),
    adaptiveEventsChildIdIdx: index("idx_adaptive_events_child_id").on(t.childId),
    adaptiveEventsCreatedAtIdx: index("idx_adaptive_events_created_at").on(t.createdAt),
    adaptiveEventsChildCreatedIdx: index("idx_adaptive_events_child_created").on(t.childId, t.createdAt),
    adaptiveEventsSchemaChk: check("adaptive_events_schema_version_check", sql`${t.schemaVersion} >= 1`),
    adaptiveEventsSequenceChk: check("adaptive_events_sequence_number_check", sql`${t.sequenceNumber} >= 0`),
    adaptiveEventsEventIdChk: check(
      "adaptive_events_event_id_check",
      sql`char_length(${t.eventId}) >= 8 AND char_length(${t.eventId}) <= 128`,
    ),
  }),
);

/** One row per child — latest adaptive state vector (dual-write with legacy snapshots). */
export const adaptiveStateCurrent = pgTable(
  "adaptive_state_current",
  {
    childId: integer("child_id").primaryKey(),
    sequenceNumber: integer("sequence_number").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    lastEventId: text("last_event_id").notNull(),
    lastEventType: text("last_event_type").notNull(),
    state: jsonb("state").$type<Record<string, unknown>>().notNull(),
    landscapeId: text("landscape_id"),
    uiContract: jsonb("ui_contract").$type<Record<string, unknown> | null>(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    adaptiveStateCurrentUpdatedAtIdx: index("idx_adaptive_state_current_updated_at").on(t.updatedAt),
    adaptiveStateCurrentSchemaChk: check(
      "adaptive_state_current_schema_version_check",
      sql`${t.schemaVersion} >= 1`,
    ),
    adaptiveStateCurrentSequenceChk: check(
      "adaptive_state_current_sequence_number_check",
      sql`${t.sequenceNumber} >= 0`,
    ),
    adaptiveStateCurrentEventIdChk: check(
      "adaptive_state_current_event_id_check",
      sql`char_length(${t.lastEventId}) >= 8 AND char_length(${t.lastEventId}) <= 128`,
    ),
  }),
);

export const adaptiveStateCheckpoints = pgTable(
  "adaptive_state_checkpoints",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    sequenceNumber: integer("sequence_number").notNull(),
    snapshot: jsonb("snapshot").$type<AdaptiveStateSnapshot>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    adaptiveStateCheckpointsChildSeqUq: uniqueIndex("adaptive_state_checkpoints_child_sequence_unique").on(
      t.childId,
      t.sequenceNumber,
    ),
    adaptiveStateCheckpointsChildIdIdx: index("idx_adaptive_state_checkpoints_child_id").on(t.childId),
    adaptiveStateCheckpointsSchemaChk: check(
      "adaptive_state_checkpoints_schema_version_check",
      sql`${t.schemaVersion} >= 1`,
    ),
    adaptiveStateCheckpointsSequenceChk: check(
      "adaptive_state_checkpoints_sequence_number_check",
      sql`${t.sequenceNumber} >= 0`,
    ),
  }),
);

export type RetentionPolicyKind =
  | "pending_review"
  | "fixed_duration"
  | "age_based"
  | "legal_hold"
  | "clinical_hold"
  | "purge_blocked";

export const dataRetentionPolicies = pgTable(
  "data_retention_policies",
  {
    id: serial("id").primaryKey(),
    domain: text("domain").notNull(),
    privacyClass: text("privacy_class").notNull(),
    retainDays: integer("retain_days"),
    policyKind: text("policy_kind").$type<RetentionPolicyKind>().notNull().default("pending_review"),
    policySpec: jsonb("policy_spec").$type<Record<string, unknown>>(),
    purgeAuthorized: boolean("purge_authorized").notNull().default(false),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "date" }),
    reviewRef: text("review_ref"),
    description: text("description"),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    dataRetentionPoliciesDomainPrivacyUq: uniqueIndex("data_retention_policies_domain_privacy_unique").on(
      t.domain,
      t.privacyClass,
    ),
    dataRetentionPoliciesRetainChk: check(
      "data_retention_policies_retain_days_check",
      sql`${t.retainDays} IS NULL OR ${t.retainDays} > 0`,
    ),
    dataRetentionPoliciesPolicyKindChk: check(
      "data_retention_policies_policy_kind_check",
      sql`${t.policyKind} IN ('pending_review', 'fixed_duration', 'age_based', 'legal_hold', 'clinical_hold', 'purge_blocked')`,
    ),
  }),
);

export const instructionalDecisions = pgTable(
  "instructional_decisions",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id")
      .notNull()
      .references(() => childProfiles.id, { onDelete: "cascade" }),
    decision: jsonb("decision").$type<InstructionalSafetyDecision>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    instructionalDecisionsChildCreatedIdx: index("idx_instructional_decisions_child_created").on(
      t.childId,
      t.createdAt,
    ),
  }),
);

export const instructionalReviewQueue = pgTable(
  "instructional_review_queue",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id")
      .notNull()
      .references(() => childProfiles.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: text("status").notNull().default("open"),
    decidedBy: text("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true, mode: "date" }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    instructionalReviewQueueChildStatusIdx: index("idx_instructional_review_queue_child_status").on(
      t.childId,
      t.status,
    ),
  }),
);

export type InstructionalDecisionDbRow = typeof instructionalDecisions.$inferSelect;
export type InsertInstructionalDecisionDbRow = typeof instructionalDecisions.$inferInsert;
export type InstructionalReviewQueueDbRow = typeof instructionalReviewQueue.$inferSelect;
export type InsertInstructionalReviewQueueDbRow = typeof instructionalReviewQueue.$inferInsert;

export const communicationMessageStatusSchema = z.enum(["draft", "sent"]);
export type CommunicationMessageStatus = z.infer<typeof communicationMessageStatusSchema>;

export const communicationMessages = pgTable(
  "communication_messages",
  {
    id: text("id").primaryKey(),
    childId: integer("child_id")
      .notNull()
      .references(() => childProfiles.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    deviceId: text("device_id").notNull(),
    segments: jsonb("segments").$type<MessageSegment[]>().notNull(),
    childConfirmed: boolean("child_confirmed").notNull().default(false),
    outputMode: text("output_mode").$type<CommunicationOutputMode>().notNull(),
    status: text("status").$type<CommunicationMessageStatus>().notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    communicationMessagesChildSessionIdx: index("idx_communication_messages_child_session").on(
      t.childId,
      t.sessionId,
      sql`${t.createdAt} DESC`,
    ),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    communicationMessagesOutputModeCheck: check("communication_messages_output_mode_check", sql`${t.outputMode} IN ('visual', 'speech_output', 'both', 'none')`),
    communicationMessagesSegmentsArrayCheck: check("communication_messages_segments_array_check", sql`jsonb_typeof(${t.segments}) = 'array'`),
    communicationMessagesStatusCheck: check("communication_messages_status_check", sql`${t.status} IN ('draft', 'sent')`),
  }),
);

export const functionalSupportPlans = pgTable(
  "functional_support_plans",
  {
    id: text("id").primaryKey(),
    childId: integer("child_id")
      .notNull()
      .references(() => childProfiles.id, { onDelete: "cascade" }),
    context: text("context").$type<FunctionalSupportContext>().notNull(),
    label: text("label").notNull(),
    selectedBy: text("selected_by").$type<"child" | "caregiver" | "teacher" | "partner">().notNull(),
    reviewedBy: text("reviewed_by").array().notNull().default(sql`'{}'::text[]`),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "date" }).notNull(),
    nextReviewAt: timestamp("next_review_at", { withTimezone: true, mode: "date" }).notNull(),
    approvedResponses: jsonb("approved_responses").$type<FunctionalSupportResponse[]>().notNull(),
    preventionSupports: jsonb("prevention_supports").$type<string[]>().notNull().default([]),
    partnerNotes: text("partner_notes"),
    safetyNotes: text("safety_notes"),
    established: boolean("established").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    functionalSupportPlansChildContextIdx: index("idx_functional_support_plans_child_context").on(
      t.childId,
      t.context,
    ),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    functionalSupportPlansContextCheck: check("functional_support_plans_context_check", sql`${t.context} IN ('transition', 'work_demand', 'waiting', 'sensory_environment', 'peer_interaction', 'hygiene', 'meal', 'community', 'custom')`),
    functionalSupportPlansResponsesArrayCheck: check("functional_support_plans_responses_array_check", sql`jsonb_typeof(${t.approvedResponses}) = 'array'`),
    functionalSupportPlansSelectedByCheck: check("functional_support_plans_selected_by_check", sql`${t.selectedBy} IN ('child', 'caregiver', 'teacher', 'partner')`),
  }),
);

export const functionalSupportEvents = pgTable(
  "functional_support_events",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id")
      .notNull()
      .references(() => childProfiles.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    contextId: text("context_id"),
    responseId: text("response_id").notNull(),
    modality: text("modality").notNull(),
    initiatedBy: text("initiated_by").$type<"child" | "partner_assisted">().notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    functionalSupportEventsChildOccurredIdx: index("idx_functional_support_events_child_occurred").on(
      t.childId,
      sql`${t.occurredAt} DESC`,
    ),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    functionalSupportEventsInitiatedByCheck: check("functional_support_events_initiated_by_check", sql`${t.initiatedBy} IN ('child', 'partner_assisted')`),
  }),
);

export const partnerResponseEvents = pgTable(
  "partner_response_events",
  {
    id: serial("id").primaryKey(),
    functionalSupportEventId: integer("functional_support_event_id")
      .notNull()
      .references(() => functionalSupportEvents.id, { onDelete: "cascade" }),
    actionId: text("action_id").notNull(),
    recordedBy: text("recorded_by").$type<"caregiver" | "teacher" | "clinician">().notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    partnerResponseEventsSupportEventIdx: index("idx_partner_response_events_support_event").on(
      t.functionalSupportEventId,
      sql`${t.occurredAt} DESC`,
    ),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    partnerResponseEventsRecordedByCheck: check("partner_response_events_recorded_by_check", sql`${t.recordedBy} IN ('caregiver', 'teacher', 'clinician')`),
  }),
);

export const repairEvents = pgTable(
  "repair_events",
  {
    id: serial("id").primaryKey(),
    actionId: text("action_id").notNull(),
    childId: integer("child_id")
      .notNull()
      .references(() => childProfiles.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    priorMessageId: text("prior_message_id"),
    newSegmentId: text("new_segment_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    repairEventsChildOccurredIdx: index("idx_repair_events_child_occurred").on(
      t.childId,
      sql`${t.occurredAt} DESC`,
    ),
  }),
);

export type CommunicationMessageRow = typeof communicationMessages.$inferSelect;
export type InsertCommunicationMessageRow = typeof communicationMessages.$inferInsert;
export type FunctionalSupportPlanRow = typeof functionalSupportPlans.$inferSelect;
export type InsertFunctionalSupportPlanRow = typeof functionalSupportPlans.$inferInsert;
export type FunctionalSupportEventRow = typeof functionalSupportEvents.$inferSelect;
export type InsertFunctionalSupportEventRow = typeof functionalSupportEvents.$inferInsert;
export type PartnerResponseEventRow = typeof partnerResponseEvents.$inferSelect;
export type InsertPartnerResponseEventRow = typeof partnerResponseEvents.$inferInsert;
export type RepairEventRow = typeof repairEvents.$inferSelect;
export type InsertRepairEventRow = typeof repairEvents.$inferInsert;

export const prompts = pgTable("prompts", {
  id: serial("id").primaryKey(),
  skillCategory: text("skill_category").notNull(),
  promptText: text("prompt_text").notNull(),
  options: jsonb("options").$type<string[]>().notNull(),
  expectedResponse: text("expected_response").notNull(),
  complexityLevel: integer("complexity_level").notNull().default(1),
  isActive: boolean("is_active").default(true),
});

export const insertUserSchema = createInsertSchema(users, {
  role: userRoleSchema.optional(),
}).omit({ id: true, createdAt: true });
export const insertSessionSchema = createInsertSchema(sessions).omit({ id: true, createdAt: true });
export const insertChildProfileSchema = createInsertSchema(childProfiles).omit({
  id: true,
  behaviorDataRevision: true,
  // D-1: server-set only; a client can never write it (PUT /api/child-profile stamps it on acknowledgeSetup).
  setupAcknowledgedAt: true,
});
export const insertParentalControlsSchema = createInsertSchema(parentalControls).omit({
  id: true,
  updatedAt: true,
});
export const insertChildScreenTimeUsageSchema = createInsertSchema(childScreenTimeUsage).omit({
  id: true,
  updatedAt: true,
});
export const insertPlaytimeSessionSchema = createInsertSchema(playtimeSessions).omit({
  id: true,
  updatedAt: true,
});
export const insertPlaytimeSettingsSchema = createInsertSchema(playtimeSettings, {
  sensoryIntensity: z.enum(["calm", "standard", "high"]),
  allowedWorldIds: z.array(z.enum(LAP_THEME_IDS as unknown as [LapThemeId, ...LapThemeId[]])).nullable(),
  allowedDomainIds: z.array(z.enum(DOMAIN_IDS as unknown as [DomainId, ...DomainId[]])).nullable(),
  requiredSubdomainIds: z.array(z.enum(SUBDOMAIN_IDS as unknown as [SubdomainId, ...SubdomainId[]])),
  // Closed set: an id outside the catalog is rejected, never stored (review of PR #214).
  allowedCustomizationIds: z
    .array(z.string().refine((id) => CUSTOMIZATION_OPTION_IDS.includes(id), "Unknown customization option"))
    .nullable(),
})
  .omit({ id: true, updatedAt: true })
  .extend({
    allowedCommunicationModalities: z
      .array(communicationModalitySchema)
      .refine((modalities) => modalities.includes("aac_symbol"), {
        message: "aac_symbol cannot be removed — AAC must always remain available.",
      }),
  });
export const insertSessionLogSchema = createInsertSchema(sessionLogs).omit({ id: true, createdAt: true });
export const insertVoiceUsageEventSchema = createInsertSchema(voiceUsageEvents).omit({ id: true, createdAt: true });
export const insertVoiceSystemEventSchema = createInsertSchema(voiceSystemEvents).omit({ id: true, createdAt: true });
export const insertEmailDeliverySchema = createInsertSchema(emailDeliveries).omit({ id: true, createdAt: true, updatedAt: true });
export const insertEmailDeliveryEventSchema = createInsertSchema(emailDeliveryEvents).omit({ id: true, createdAt: true });
export const insertMailProviderConnectionSchema = createInsertSchema(mailProviderConnections).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertMailboxSchema = createInsertSchema(mailboxes).omit({ id: true, createdAt: true, updatedAt: true });
export const insertMailSyncCursorSchema = createInsertSchema(mailSyncCursors).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertMailMessageSchema = createInsertSchema(mailMessages).omit({ id: true, createdAt: true, updatedAt: true });
export const insertMailAttachmentSchema = createInsertSchema(mailAttachments).omit({ id: true, createdAt: true });
export const insertEmailInboxMessageSchema = createInsertSchema(emailInboxMessages).omit({ id: true, createdAt: true });
export const insertAdaptiveStateSnapshotSchema = createInsertSchema(adaptiveStateSnapshots).omit({ id: true, createdAt: true });
export const insertAdaptiveAuditEventSchema = createInsertSchema(adaptiveAuditEvents).omit({ id: true, createdAt: true });
export const insertPromptSchema = createInsertSchema(prompts).omit({ id: true });

export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type ChildProfile = typeof childProfiles.$inferSelect;
export type InsertChildProfile = z.infer<typeof insertChildProfileSchema>;
export type ParentalControlsRow = typeof parentalControls.$inferSelect;
export type InsertParentalControlsRow = z.infer<typeof insertParentalControlsSchema>;
export type ChildScreenTimeUsageRow = typeof childScreenTimeUsage.$inferSelect;
export type InsertChildScreenTimeUsageRow = z.infer<typeof insertChildScreenTimeUsageSchema>;
export type PlaytimeSessionRow = typeof playtimeSessions.$inferSelect;
export type InsertPlaytimeSessionRow = z.infer<typeof insertPlaytimeSessionSchema>;
export type ChildModeLockRow = typeof childModeLocks.$inferSelect;
export type InsertChildModeLockRow = typeof childModeLocks.$inferInsert;
export type PlaytimeSettingsRow = typeof playtimeSettings.$inferSelect;
export type InsertPlaytimeSettingsRow = z.infer<typeof insertPlaytimeSettingsSchema>;
export type PronunciationOverrideRow = typeof pronunciationOverrides.$inferSelect;
export type InsertPronunciationOverrideRow = typeof pronunciationOverrides.$inferInsert;
export type SessionLog = typeof sessionLogs.$inferSelect;
export type InsertSessionLog = z.infer<typeof insertSessionLogSchema>;
export type VoiceUsageEvent = typeof voiceUsageEvents.$inferSelect;
export type InsertVoiceUsageEvent = typeof voiceUsageEvents.$inferInsert;
export type VoiceSystemEvent = typeof voiceSystemEvents.$inferSelect;
export type InsertVoiceSystemEvent = typeof voiceSystemEvents.$inferInsert;
export type EmailDelivery = typeof emailDeliveries.$inferSelect;
export type InsertEmailDelivery = typeof emailDeliveries.$inferInsert;
export type EmailDeliveryEvent = typeof emailDeliveryEvents.$inferSelect;
export type InsertEmailDeliveryEvent = typeof emailDeliveryEvents.$inferInsert;
export type MailProviderConnection = typeof mailProviderConnections.$inferSelect;
export type InsertMailProviderConnection = typeof mailProviderConnections.$inferInsert;
export type Mailbox = typeof mailboxes.$inferSelect;
export type InsertMailbox = typeof mailboxes.$inferInsert;
export type MailSyncCursor = typeof mailSyncCursors.$inferSelect;
export type InsertMailSyncCursor = typeof mailSyncCursors.$inferInsert;
export type MailMessage = typeof mailMessages.$inferSelect;
export type InsertMailMessage = typeof mailMessages.$inferInsert;
export type MailAttachment = typeof mailAttachments.$inferSelect;
export type InsertMailAttachment = typeof mailAttachments.$inferInsert;
export type EmailInboxMessage = typeof emailInboxMessages.$inferSelect;
export type InsertEmailInboxMessage = typeof emailInboxMessages.$inferInsert;
export type AdaptiveStateSnapshotRow = typeof adaptiveStateSnapshots.$inferSelect;
export type InsertAdaptiveStateSnapshotRow = typeof adaptiveStateSnapshots.$inferInsert;
export type AdaptiveAuditEventRow = typeof adaptiveAuditEvents.$inferSelect;
export type InsertAdaptiveAuditEventRow = typeof adaptiveAuditEvents.$inferInsert;
export type AdaptiveEventRow = typeof adaptiveEvents.$inferSelect;
export type InsertAdaptiveEventRow = typeof adaptiveEvents.$inferInsert;
export type AdaptiveStateCurrentRow = typeof adaptiveStateCurrent.$inferSelect;
export type InsertAdaptiveStateCurrentRow = typeof adaptiveStateCurrent.$inferInsert;
export type AdaptiveStateCheckpointRow = typeof adaptiveStateCheckpoints.$inferSelect;
export type InsertAdaptiveStateCheckpointRow = typeof adaptiveStateCheckpoints.$inferInsert;
export type DataRetentionPolicyRow = typeof dataRetentionPolicies.$inferSelect;
export type Prompt = typeof prompts.$inferSelect;
export type InsertPrompt = z.infer<typeof insertPromptSchema>;

/** `setupAcknowledgedAt` is server-only (D-1): never in a client request schema, only set by the route. */
export type UpdateChildProfileRequest = Partial<Omit<InsertChildProfile, "userId">> & { setupAcknowledgedAt?: Date };

// ABA-aligned skill assessment: core + physical + advanced; support tier is descriptive
export type { AssessmentDomainScores } from "./assessmentSchema";
export {
  skillAssessments,
  insertSkillAssessmentSchema,
  submitSkillAssessmentInputSchema,
  assessmentItemResponseInputSchema,
  assessmentResponses,
  shadowScores,
  type SkillAssessment,
  type InsertSkillAssessment,
  type SubmitSkillAssessmentInput,
  type AssessmentResponseRow,
  type ShadowScoreRow,
  itemBank,
  itemBank3plSchema,
  type ItemBankRow,
  type ItemBankStatus,
  threePlProbability,
} from "./assessmentSchema";

export const carePlanItems = pgTable("care_plan_items", {
  id: serial("id").primaryKey(),
  childId: integer("child_id").notNull(),
  goalText: text("goal_text").notNull(),
  reviewDate: timestamp("review_date").notNull(),
  notes: text("notes"),
  status: text("status").default("active"),
  interventionId: text("intervention_id"),
  sourcePatternId: text("source_pattern_id"),
  sourceRuleId: text("source_rule_id"),
  /** Plan 2.2: the BLM rule set that produced this item, stamped at apply (migration 080). */
  rulesetVersion: text("ruleset_version"),
  appliedAt: timestamp("applied_at", { withTimezone: true, mode: "date" }),
  source: text("source").notNull().default("manual"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => ({
  // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
  carePlanItemsChildIdFkey: foreignKey({ name: "care_plan_items_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
}));

export const interventionCompletions = pgTable(
  "intervention_completions",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    interventionId: text("intervention_id").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "date" }).notNull(),
    source: text("source").notNull().default("manual"),
    carePlanItemId: integer("care_plan_item_id"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    interventionCompletionsChildIdx: index("idx_ic_child_id").on(t.childId),
    interventionCompletionsIdempotency: uniqueIndex("idx_ic_child_intervention_completed_at").on(
      t.childId,
      t.interventionId,
      t.completedAt,
    ),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    interventionCompletionsSourceCheck: check("intervention_completions_source_check", sql`${t.source} IN ('manual', 'inferred')`),
    interventionCompletionsChildIdFkey: foreignKey({ name: "intervention_completions_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
  }),
);

export const outcomeSnapshots = pgTable(
  "outcome_snapshots",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    snapshotAt: timestamp("snapshot_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    windowDays: integer("window_days").notNull().default(28),
    patternIds: jsonb("pattern_ids").$type<string[]>().notNull().default([]),
    severityCounts: jsonb("severity_counts").$type<{ low: number; medium: number; high: number }>().notNull(),
    abcEventCount: integer("abc_event_count").notNull().default(0),
    /** Every recommendation the BLM generated (ADR-019 "generated"); not what the caregiver saw or adopted. */
    recommendationIds: jsonb("recommendation_ids").$type<string[]>().notNull().default([]),
    /** ADR-019 / migration 086: displayed, selected, gate allowed/refused, applied and in-plan ids, kept apart. */
    recommendationLineage: jsonb("recommendation_lineage")
      .$type<import("./behavior/feedbackContract").RecommendationLineage>()
      .notNull()
      .default({ displayed: [], selected: [], gateAllowed: [], gateRefused: [], applied: [], inPlan: [] }),
    adherence7d: jsonb("adherence_7d").$type<number | null>(),
    /** Plan 2.2: the BLM rule set whose recommendations this snapshot records (migration 080). */
    rulesetVersion: text("ruleset_version"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    outcomeSnapshotsChildIdx: index("idx_os_child_snapshot").on(t.childId, t.snapshotAt),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    outcomeSnapshotsChildIdFkey: foreignKey({ name: "outcome_snapshots_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
  }),
);

/**
 * Consolidation package 4 / ADR-019 §4 (migration 087): a caregiver's report about trying an idea. Kept apart from
 * completions; no BLM, crisis or rule-effectiveness module reads it (shared/behavior/outcomeReportIsolation.test.ts).
 */
export const caregiverOutcomeReports = pgTable(
  "caregiver_outcome_reports",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    interventionId: text("intervention_id").notNull(),
    carePlanItemId: integer("care_plan_item_id"),
    /** D1 (migration 091): the plan item this report was about, when a plan replace removed it. No key: it is gone. */
    previousPlanItemId: integer("previous_plan_item_id"),
    /** D1 (migration 091): the plan replace that removed that item; names the previous plan by its goals. */
    previousPlanReplaceId: integer("previous_plan_replace_id"),
    report: text("report").$type<import("./behavior/feedbackContract").CaregiverOutcomeReport>().notNull(),
    reportedAt: timestamp("reported_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    caregiverOutcomeReportsChildIdx: index("idx_cor_child_reported_at").on(t.childId, t.reportedAt),
    // Matches migration 091 by name, so db:push creates it too. SET NULL: account deletion removes the replace record
    // first (server/accountDeletion/childDataTables.ts).
    caregiverOutcomeReportsPreviousPlanReplace: foreignKey({
      name: "caregiver_outcome_reports_previous_plan_replace_id_fkey",
      columns: [t.previousPlanReplaceId],
      foreignColumns: [carePlanReplaceAudit.id],
    }).onDelete("set null"),
    // Matches migration 087, so a db:push database refuses an unapproved report too.
    caregiverOutcomeReportsReportKnown: check(
      "caregiver_outcome_reports_report_known",
      sql`${t.report} IN ('tried', 'helped', 'did_not_help', 'not_a_fit', 'needs_support')`,
    ),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    caregiverOutcomeReportsChildIdFkey: foreignKey({ name: "caregiver_outcome_reports_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
  }),
);

export type CaregiverOutcomeReportRow = typeof caregiverOutcomeReports.$inferSelect;
export type InsertCaregiverOutcomeReport = {
  childId: number;
  interventionId: string;
  carePlanItemId: number | null;
  report: import("./behavior/feedbackContract").CaregiverOutcomeReport;
  /** Defaults to now; set only by tests and backfills. */
  reportedAt?: Date;
};

/**
 * Consolidation package 5 (migration 088): the therapist review channel. A therapist's finding and the caregiver's
 * decision; never applied to the care plan or settings automatically. Not read by the BLM, crisis or rule monitoring.
 */
export const therapistReviews = pgTable(
  "therapist_reviews",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    openedBy: text("opened_by").$type<"caregiver" | "therapist">().notNull(),
    status: text("status").$type<"requested" | "reviewed">().notNull(),
    interventionId: text("intervention_id"),
    carePlanItemId: integer("care_plan_item_id"),
    therapistId: integer("therapist_id"),
    finding: text("finding").$type<import("./behavior/therapistReviewContract").TherapistReviewFinding>(),
    note: text("note"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "date" }),
    decision: text("decision").$type<import("./behavior/therapistReviewContract").CaregiverReviewDecision>(),
    decidedAt: timestamp("decided_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    therapistReviewsChildIdx: index("idx_tr_child_created_at").on(t.childId, t.createdAt),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    therapistReviewsChildIdFkey: foreignKey({ name: "therapist_reviews_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
    therapistReviewsTherapistIdFkey: foreignKey({ name: "therapist_reviews_therapist_id_fkey", columns: [t.therapistId], foreignColumns: [users.id] }).onDelete("set null"),
  }),
);

export type TherapistReviewRow = typeof therapistReviews.$inferSelect;
export type InsertTherapistReview = Omit<TherapistReviewRow, "id" | "createdAt"> & { createdAt?: Date };

export type InterventionCompletion = typeof interventionCompletions.$inferSelect;
export type InsertInterventionCompletion = {
  childId: number;
  interventionId: string;
  completedAt: Date;
  source?: "manual" | "inferred";
  carePlanItemId?: number | null;
  notes?: string | null;
};

export type OutcomeSnapshot = typeof outcomeSnapshots.$inferSelect;
export type InsertOutcomeSnapshot = {
  windowDays: number;
  patternIds: string[];
  severityCounts: { low: number; medium: number; high: number };
  abcEventCount: number;
  recommendationIds: string[];
  /** ADR-019: each lineage state apart. Omitted only by writers that have none (stored as all-empty). */
  recommendationLineage?: import("./behavior/feedbackContract").RecommendationLineage;
  adherence7d?: number | null;
  /** Plan 2.2: stamped on the snapshot and the items applied with it. */
  rulesetVersion?: string | null;
};

/** Plan 2.2 (docs/behavior/RULE_EFFECTIVENESS.md): counts per rule key and closed cohort week, no ids. */
export const ruleEffectivenessWeekly = pgTable(
  "rule_effectiveness_weekly",
  {
    id: serial("id").primaryKey(),
    rulesetVersion: text("ruleset_version").notNull(),
    ruleId: text("rule_id").notNull(),
    appliedWeek: date("applied_week").notNull(),
    recommended: integer("recommended").notNull(),
    applied: integer("applied").notNull(),
    practising: integer("practising").notNull(),
    pastReview: integer("past_review").notNull(),
    stalled: integer("stalled").notNull(),
    mature: integer("mature").notNull(),
    improving: integer("improving").notNull(),
    adverse: integer("adverse").notNull(),
    neutral: integer("neutral").notNull(),
    households: integer("households").notNull(),
    revision: integer("revision").notNull().default(1),
    revisionReason: text("revision_reason"),
    computedAt: timestamp("computed_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    ruleEffectivenessWeeklyKey: uniqueIndex("rule_effectiveness_weekly_key").on(
      t.rulesetVersion,
      t.ruleId,
      t.appliedWeek,
      t.revision,
    ),
    ruleEffectivenessWeeklyRevisionReason: check(
      "rule_effectiveness_weekly_revision_reason",
      sql`${t.revision} = 1 OR ${t.revisionReason} IS NOT NULL`,
    ),
  }),
);
export type RuleEffectivenessWeeklyRow = typeof ruleEffectivenessWeekly.$inferSelect;

/** Plan 2.2b/c: clinician review flags; metrics_json holds trailing-window aggregates, no ids. */
export const ruleEffectivenessFlags = pgTable(
  "rule_effectiveness_flags",
  {
    id: serial("id").primaryKey(),
    rulesetVersion: text("ruleset_version").notNull(),
    ruleId: text("rule_id").notNull(),
    trigger: text("trigger").$type<"stall_rate" | "adverse_rate" | "apply_rate">().notNull(),
    windowEnd: date("window_end").notNull(),
    metricsJson: jsonb("metrics_json").$type<Record<string, number | null>>().notNull(),
    status: text("status").$type<"open" | "reviewed">().notNull().default("open"),
    reviewedBy: text("reviewed_by"),
    decision: text("decision").$type<"keep" | "adjust" | "retire">(),
    decidedAt: timestamp("decided_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    ruleEffectivenessFlagsKey: uniqueIndex("rule_effectiveness_flags_key").on(
      t.rulesetVersion,
      t.ruleId,
      t.trigger,
      t.windowEnd,
    ),
    ruleEffectivenessFlagsTrigger: check(
      "rule_effectiveness_flags_trigger",
      sql`${t.trigger} IN ('stall_rate', 'adverse_rate', 'apply_rate')`,
    ),
    ruleEffectivenessFlagsStatus: check("rule_effectiveness_flags_status", sql`${t.status} IN ('open', 'reviewed')`),
    ruleEffectivenessFlagsDecision: check(
      "rule_effectiveness_flags_decision",
      sql`${t.decision} IS NULL OR ${t.decision} IN ('keep', 'adjust', 'retire')`,
    ),
  }),
);
export type RuleEffectivenessFlagRow = typeof ruleEffectivenessFlags.$inferSelect;

export const crisisTriggerTypeSchema = z.enum([
  "pattern_threshold",
  "caregiver_sos",
  "recommendation_neglect",
  "child_safety_signal",
]);
export type CrisisTriggerType = z.infer<typeof crisisTriggerTypeSchema>;

export const crisisSeveritySchema = z.enum(["warning", "urgent", "critical"]);
export type CrisisSeverity = z.infer<typeof crisisSeveritySchema>;

export const crisisStatusSchema = z.enum(["open", "acknowledged", "escalated", "resolved"]);
export type CrisisStatus = z.infer<typeof crisisStatusSchema>;

export const therapistInvites = pgTable("therapist_invites", buildTherapistInvitesColumns(), (t) => ({
  // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
  therapistInvitesStatusCheck: check("therapist_invites_status_check", sql`${t.status} IN ('pending', 'accepted', 'revoked', 'expired')`),
  therapistInvitesCaregiverIdFkey: foreignKey({ name: "therapist_invites_caregiver_id_fkey", columns: [t.caregiverId], foreignColumns: [users.id] }).onDelete("cascade"),
  therapistInvitesChildIdFkey: foreignKey({ name: "therapist_invites_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
  therapistInvitesRevokedByFkey: foreignKey({ name: "therapist_invites_revoked_by_fkey", columns: [t.revokedBy], foreignColumns: [users.id] }),
  therapistInvitesTherapistIdFkey: foreignKey({ name: "therapist_invites_therapist_id_fkey", columns: [t.therapistId], foreignColumns: [users.id] }).onDelete("set null"),
}));

export const therapistChildLinks = pgTable("therapist_child_links", buildTherapistChildLinksColumns(), (t) => ({
  // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
  therapistChildLinksStatusCheck: check("therapist_child_links_status_check", sql`${t.status} IN ('active', 'revoked')`),
  therapistChildLinksCaregiverIdFkey: foreignKey({ name: "therapist_child_links_caregiver_id_fkey", columns: [t.caregiverId], foreignColumns: [users.id] }).onDelete("cascade"),
  therapistChildLinksChildIdFkey: foreignKey({ name: "therapist_child_links_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
  therapistChildLinksInviteIdFkey: foreignKey({ name: "therapist_child_links_invite_id_fkey", columns: [t.inviteId], foreignColumns: [therapistInvites.id] }),
  therapistChildLinksRevokedByFkey: foreignKey({ name: "therapist_child_links_revoked_by_fkey", columns: [t.revokedBy], foreignColumns: [users.id] }),
  therapistChildLinksTherapistIdFkey: foreignKey({ name: "therapist_child_links_therapist_id_fkey", columns: [t.therapistId], foreignColumns: [users.id] }).onDelete("cascade"),
  therapistChildLinksTherapistIdChildIdKey: unique("therapist_child_links_therapist_id_child_id_key").on(t.therapistId, t.childId),
}));

export const crisisSignalSnapshots = pgTable(
  "crisis_signal_snapshots",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    capturedAt: timestamp("captured_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    source: text("source").notNull(),
    windowDays: integer("window_days").notNull().default(28),
    patternIds: jsonb("pattern_ids").$type<string[]>().notNull().default([]),
    actionPatternIds: jsonb("action_pattern_ids").$type<string[]>().notNull().default([]),
    recommendationIds: jsonb("recommendation_ids").$type<string[]>().notNull().default([]),
    abcEventCount: integer("abc_event_count").notNull().default(0),
    tabletSummary: jsonb("tablet_summary").$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => ({
    crisisSignalSnapshotsChildIdx: index("idx_css_child_captured").on(t.childId, t.capturedAt),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    crisisSignalSnapshotsSourceCheck: check("crisis_signal_snapshots_source_check", sql`${t.source} IN ('abc_ingest', 'tablet_ingest', 'sweep', 'manual_sos', 'child_safety_signal')`),
    crisisSignalSnapshotsChildIdFkey: foreignKey({ name: "crisis_signal_snapshots_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
  }),
);

export const crisisEvents = pgTable("crisis_events", {
  id: serial("id").primaryKey(),
  childId: integer("child_id").notNull(),
  triggerType: text("trigger_type").$type<CrisisTriggerType>().notNull(),
  severity: text("severity").$type<CrisisSeverity>().notNull().default("warning"),
  status: text("status").$type<CrisisStatus>().notNull().default("open"),
  triggerPayload: jsonb("trigger_payload").$type<Record<string, unknown>>().notNull().default({}),
  firedAt: timestamp("fired_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true, mode: "date" }),
  acknowledgedBy: integer("acknowledged_by"),
  escalatedAt: timestamp("escalated_at", { withTimezone: true, mode: "date" }),
  escalatedBy: integer("escalated_by"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: "date" }),
  resolvedBy: integer("resolved_by"),
  resolutionNote: text("resolution_note"),
}, (t) => ({
  // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
  crisisEventsSeverityCheck: check("crisis_events_severity_check", sql`${t.severity} IN ('warning', 'urgent', 'critical')`),
  crisisEventsStatusCheck: check("crisis_events_status_check", sql`${t.status} IN ('open', 'acknowledged', 'escalated', 'resolved')`),
  crisisEventsTriggerTypeCheck: check("crisis_events_trigger_type_check", sql`${t.triggerType} IN ('pattern_threshold', 'caregiver_sos', 'recommendation_neglect', 'child_safety_signal')`),
  crisisEventsAcknowledgedByFkey: foreignKey({ name: "crisis_events_acknowledged_by_fkey", columns: [t.acknowledgedBy], foreignColumns: [users.id] }),
  crisisEventsChildIdFkey: foreignKey({ name: "crisis_events_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
  crisisEventsEscalatedByFkey: foreignKey({ name: "crisis_events_escalated_by_fkey", columns: [t.escalatedBy], foreignColumns: [users.id] }),
  crisisEventsResolvedByFkey: foreignKey({ name: "crisis_events_resolved_by_fkey", columns: [t.resolvedBy], foreignColumns: [users.id] }),
}));

export const crisisAlertDeliveries = pgTable("crisis_alert_deliveries", {
  id: serial("id").primaryKey(),
  crisisEventId: integer("crisis_event_id").notNull(),
  recipientId: integer("recipient_id").notNull(),
  channel: text("channel").notNull(),
  status: text("status").notNull().default("pending"),
  deliveredAt: timestamp("delivered_at", { withTimezone: true, mode: "date" }),
  failureReason: text("failure_reason"),
  attemptCount: integer("attempt_count").notNull().default(0),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true, mode: "date" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (t) => ({
  // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
  crisisAlertDeliveriesChannelCheck: check("crisis_alert_deliveries_channel_check", sql`${t.channel} IN ('in_app', 'email')`),
  crisisAlertDeliveriesCrisisEventIdFkey: foreignKey({ name: "crisis_alert_deliveries_crisis_event_id_fkey", columns: [t.crisisEventId], foreignColumns: [crisisEvents.id] }).onDelete("cascade"),
  crisisAlertDeliveriesRecipientIdFkey: foreignKey({ name: "crisis_alert_deliveries_recipient_id_fkey", columns: [t.recipientId], foreignColumns: [users.id] }),
}));

export const crisisSuppressionRules = pgTable("crisis_suppression_rules", {
  id: serial("id").primaryKey(),
  childId: integer("child_id").notNull(),
  triggerType: text("trigger_type").$type<CrisisTriggerType>().notNull(),
  suppressedUntil: timestamp("suppressed_until", { withTimezone: true, mode: "date" }).notNull(),
  createdByEvent: integer("created_by_event"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (t) => ({
  // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
  crisisSuppressionRulesChildIdFkey: foreignKey({ name: "crisis_suppression_rules_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
  crisisSuppressionRulesCreatedByEventFkey: foreignKey({ name: "crisis_suppression_rules_created_by_event_fkey", columns: [t.createdByEvent], foreignColumns: [crisisEvents.id] }),
}));

export type TherapistInvite = typeof therapistInvites.$inferSelect;
export type TherapistChildLink = typeof therapistChildLinks.$inferSelect;

export const therapistAccessLog = pgTable(
  "therapist_access_log",
  {
    id: serial("id").primaryKey(),
    therapistId: integer("therapist_id").notNull(),
    childId: integer("child_id").notNull(),
    route: text("route").notNull(),
    method: text("method").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    requestId: text("request_id"),
  },
  (t) => ({
    therapistAccessChildIdx: index("idx_therapist_access_log_therapist_child").on(
      t.therapistId,
      t.childId,
      t.occurredAt,
    ),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    therapistAccessLogTherapistIdFkey: foreignKey({ name: "therapist_access_log_therapist_id_fkey", columns: [t.therapistId], foreignColumns: [users.id] }).onDelete("cascade"),
  }),
);

export type TherapistAccessLogRow = typeof therapistAccessLog.$inferSelect;
export type CrisisSignalSnapshot = typeof crisisSignalSnapshots.$inferSelect;
export type CrisisEvent = typeof crisisEvents.$inferSelect;
export type CrisisAlertDelivery = typeof crisisAlertDeliveries.$inferSelect;
export type CrisisSuppressionRule = typeof crisisSuppressionRules.$inferSelect;

export type InsertCrisisSignalSnapshot = {
  childId: number;
  source: string;
  windowDays: number;
  patternIds: string[];
  actionPatternIds: string[];
  recommendationIds: string[];
  abcEventCount: number;
  tabletSummary: Record<string, unknown>;
};

export type InsertCrisisEvent = {
  childId: number;
  triggerType: CrisisTriggerType;
  severity: CrisisSeverity;
  triggerPayload: Record<string, unknown>;
};

export const insertCarePlanItemSchema = createInsertSchema(carePlanItems).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type CarePlanItem = typeof carePlanItems.$inferSelect;
export type InsertCarePlanItem = z.infer<typeof insertCarePlanItemSchema>;

export const tabletEventTypeSchema = z.enum([
  "communication_tap",
  "mode_switch",
  "prompt_started",
  "prompt_answered",
  "prompt_completed",
  "game_started",
  "game_completed",
  "voice_playback_requested",
  "regulation_enter_requested",
  "regulation_exit_requested",
  "asl_opened",
  "break_requested",
  "stop_requested",
  "help_requested",
  "simpler_activity_requested",
  "different_activity_requested",
  "repeat_requested",
  "more_time_requested",
  // 2026-10-28: the child reported distress or pain on the board (a distress tile, or the pain-scale message).
  "distress_reported",
]);
export type TabletEventType = z.infer<typeof tabletEventTypeSchema>;

export const tabletEvents = pgTable(
  "tablet_events",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    /** Client-generated UUID for idempotency (dedupe retries/offline replays). */
    clientEventId: text("client_event_id").notNull(),
    eventType: text("event_type").$type<TabletEventType>().notNull(),
    /** Event payload must stay non-PHI and child-scoped; used for analytics/pattern detection. */
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    tabletEventsChildIdIdx: index("idx_tablet_events_child_id").on(t.childId),
    tabletEventsOccurredAtIdx: index("idx_tablet_events_occurred_at").on(t.occurredAt),
    tabletEventsClientIdUnique: uniqueIndex("tablet_events_client_event_id_unique").on(t.clientEventId),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    tabletEventsChildIdFkey: foreignKey({ name: "tablet_events_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
  }),
);

export const insertTabletEventSchema = createInsertSchema(tabletEvents).omit({
  id: true,
  receivedAt: true,
});

export type TabletEvent = typeof tabletEvents.$inferSelect;
export type InsertTabletEvent = z.infer<typeof insertTabletEventSchema>;

export const behaviorEventSeveritySchema = z.enum(["low", "medium", "high"]);
export type BehaviorEventSeverity = z.infer<typeof behaviorEventSeveritySchema>;

export const familiaritySchema = z.enum(["known", "novel"]);
export type Familiarity = z.infer<typeof familiaritySchema>;

export const analysisPeriodSchema = z.enum(["baseline", "intervention"]);
export type AnalysisPeriod = z.infer<typeof analysisPeriodSchema>;

export const behaviorEvents = pgTable(
  "behavior_events",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    /** Antecedent — what happened immediately before the behavior. */
    antecedent: text("antecedent").notNull(),
    /** Topography — observable behavior description. */
    behavior: text("behavior").notNull(),
    /** Consequence — what followed the behavior (required for future function analysis). */
    consequence: text("consequence").notNull(),
    severity: text("severity").$type<BehaviorEventSeverity>().notNull().default("medium"),
    contextTags: jsonb("context_tags").$type<string[]>().notNull().default([]),
    notes: text("notes"),
    /** Episode duration in milliseconds when known. */
    durationMs: integer("duration_ms"),
    endedAt: timestamp("ended_at", { withTimezone: true, mode: "date" }),
    settingFamiliarity: text("setting_familiarity").$type<Familiarity>().notNull().default("known"),
    personFamiliarity: text("person_familiarity").$type<Familiarity>().notNull().default("known"),
    /** baseline vs intervention phase for trend queries. */
    analysisPeriod: text("analysis_period").$type<AnalysisPeriod>().notNull().default("intervention"),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    behaviorEventsChildIdIdx: index("idx_behavior_events_child_id").on(t.childId),
    behaviorEventsOccurredAtIdx: index("idx_behavior_events_occurred_at").on(t.occurredAt),
    behaviorEventsSeverityIdx: index("idx_behavior_events_severity").on(t.severity),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    behaviorEventsChildIdFkey: foreignKey({ name: "behavior_events_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
  }),
);

export const insertBehaviorEventSchema = createInsertSchema(behaviorEvents).omit({
  id: true,
  createdAt: true,
});

export type BehaviorEvent = typeof behaviorEvents.$inferSelect;
export type InsertBehaviorEvent = z.infer<typeof insertBehaviorEventSchema>;

/** Transactional outbox for Redis Streams relay (domain write + outbox commit together). */
export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: serial("id").primaryKey(),
    eventId: uuid("event_id").notNull(),
    aggregateType: text("aggregate_type").notNull(),
    aggregateId: text("aggregate_id").notNull(),
    eventType: text("event_type").notNull(),
    /** Full AuxelEvent envelope JSON. */
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true, mode: "date" }),
    /** Soft-claim lease timestamp; cleared on publish/fail. Stale after OUTBOX_CLAIM_LEASE_MS. */
    claimedAt: timestamp("claimed_at", { withTimezone: true, mode: "date" }),
    attemptCount: integer("attempt_count").notNull().default(0),
    lastError: text("last_error"),
  },
  (t) => ({
    outboxEventsEventIdUnique: uniqueIndex("outbox_events_event_id_unique").on(t.eventId),
    outboxEventsUnpublishedIdx: index("idx_outbox_events_unpublished").on(t.id),
    outboxEventsAggregateIdx: index("idx_outbox_events_aggregate").on(t.aggregateType, t.aggregateId),
    outboxEventsClaimedAtIdx: index("idx_outbox_events_claimed_at").on(t.claimedAt),
  }),
);

export type OutboxEvent = typeof outboxEvents.$inferSelect;
export type InsertOutboxEvent = {
  eventId: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: Record<string, unknown>;
  publishedAt?: Date | null;
  claimedAt?: Date | null;
  attemptCount?: number;
  lastError?: string | null;
};

export {
  skillDomainSchema,
  type SkillDomain,
  promptLevelSchema,
  type PromptLevel,
  skillTargets,
  skillSessionLogs,
  type SkillTargetRow,
  type SkillSessionLogRow,
} from "./assessmentSchema";

export const learnerProfiles = pgTable("learner_profile", {
  childId: integer("child_id").primaryKey(),
  reinforcerCategories: jsonb("reinforcer_categories").$type<string[]>().notNull().default([]),
  regulationStrategies: jsonb("regulation_strategies").$type<string[]>().notNull().default([]),
  knownDifficultyContexts: jsonb("known_difficulty_contexts").$type<string[]>().notNull().default([]),
  availableSettings: jsonb("available_settings").$type<string[]>().notNull().default([]),
  highAversionTriggers: jsonb("high_aversion_triggers").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (t) => ({
  // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
  learnerProfileChildIdFkey: foreignKey({ name: "learner_profile_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
}));

export type LearnerProfileRow = typeof learnerProfiles.$inferSelect;
export type InsertLearnerProfile = typeof learnerProfiles.$inferInsert;

export const behaviorApplyIdempotency = pgTable(
  "behavior_apply_idempotency",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    appliedAt: timestamp("applied_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    behaviorApplyIdempotencyUnique: uniqueIndex("behavior_apply_idempotency_child_key").on(
      t.childId,
      t.idempotencyKey,
    ),
    behaviorApplyIdempotencyAppliedAtIdx: index("idx_bai_applied_at").on(t.appliedAt),
  }),
);

export type BehaviorApplyIdempotencyRow = typeof behaviorApplyIdempotency.$inferSelect;

export const carePlanReplaceAudit = pgTable(
  "care_plan_replace_audit",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    actorUserId: integer("actor_user_id").notNull(),
    replacedAt: timestamp("replaced_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    priorItemCount: integer("prior_item_count").notNull(),
    newItemCount: integer("new_item_count").notNull(),
    priorItemsJson: jsonb("prior_items_json").$type<unknown[]>().notNull().default([]),
    newItemsJson: jsonb("new_items_json").$type<unknown[]>().notNull().default([]),
  },
  (t) => ({
    carePlanReplaceAuditChildIdx: index("idx_cpra_child_replaced").on(t.childId, t.replacedAt),
  }),
);

export type CarePlanReplaceAuditRow = typeof carePlanReplaceAudit.$inferSelect;

export const lapStarLedger = pgTable(
  "lap_star_ledger",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    delta: integer("delta").notNull(),
    reason: text("reason").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    lapStarLedgerChildIdx: index("idx_lap_star_ledger_child").on(t.childId, t.occurredAt),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    lapStarLedgerChildIdFkey: foreignKey({ name: "lap_star_ledger_child_id_fkey", columns: [t.childId], foreignColumns: [childProfiles.id] }).onDelete("cascade"),
  }),
);

export type LapStarLedgerRow = typeof lapStarLedger.$inferSelect;

/**
 * One row per accepted Playtime trial (AU-PLAY-03) — durable, uniqueness-constrained ledger
 * driving the non-clinical "world state" unlock system. Unique on (childId, trialId) so a
 * client offline-queue replay or a server restart (registerLearnAndPlayRoutes.ts's in-memory
 * trialById dedup map is NOT durable) can never double-count. Counts are always derived by
 * reading this table (COUNT(*) GROUP BY location_id) — nothing about location unlocks is ever
 * stored as a mutable scalar, so it can't drift out of sync with the ledger.
 */
export const playtimeWorldActivityLedger = pgTable(
  "playtime_world_activity_ledger",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull().references(() => childProfiles.id, { onDelete: "cascade" }),
    trialId: text("trial_id").notNull(),
    locationId: text("location_id").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    playtimeWorldActivityLedgerChildTrialUq: uniqueIndex(
      "playtime_world_activity_ledger_child_trial_unique",
    ).on(t.childId, t.trialId),
    playtimeWorldActivityLedgerChildIdx: index("idx_playtime_world_activity_ledger_child").on(
      t.childId,
      t.occurredAt,
    ),
    playtimeWorldActivityLedgerLocationChk: check(
      "playtime_world_activity_ledger_location_check",
      sql`${t.locationId} IN ('train_station','dino_dig')`,
    ),
  }),
);

export type PlaytimeWorldActivityLedgerRow = typeof playtimeWorldActivityLedger.$inferSelect;

/**
 * Singleton per child (AU-PLAY-03) — just a "where did the child last tap into" pointer.
 * Deliberately not versioned/audited like lapThemePreference: this is child-earned/child-driven
 * navigation state, not a caregiver-controlled setting.
 */
export const playtimeWorldVisit = pgTable("playtime_world_visit", {
  childId: integer("child_id")
    .primaryKey()
    .references(() => childProfiles.id, { onDelete: "cascade" }),
  lastVisitedLocationId: text("last_visited_location_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
});

export type PlaytimeWorldVisitRow = typeof playtimeWorldVisit.$inferSelect;

/**
 * Stored objects still to delete after an account deletion (S3-3, migration 075). Written in the
 * same transaction that deletes the account's rows; a record goes once its object is gone, and a
 * sweeper retries the rest. Holds only the object key: no user or child column.
 */
export const pendingObjectDeletions = pgTable(
  "pending_object_deletions",
  {
    id: serial("id").primaryKey(),
    objectKey: text("object_key").notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true, mode: "date" }),
  },
  (t) => ({
    pendingObjectDeletionsKeyUq: uniqueIndex("pending_object_deletions_key_unique").on(t.objectKey),
    pendingObjectDeletionsRequestedIdx: index("idx_pending_object_deletions_requested").on(t.requestedAt),
  }),
);

export type PendingObjectDeletionRow = typeof pendingObjectDeletions.$inferSelect;

/**
 * Tombstone of every deleted account (S3-4, migration 078). Written in the deletion transaction and
 * never deleted by it; a restore re-applies it, and the event-stream job drops the listed children's
 * entries. Integer ids only.
 */
export const accountDeletions = pgTable(
  "account_deletions",
  {
    accountId: integer("account_id").primaryKey(),
    childIds: integer("child_ids").array().notNull().default(sql`'{}'::integer[]`),
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    reason: text("reason").notNull(),
  },
  (t) => ({
    accountDeletionsReasonChk: check("account_deletions_reason_check", sql`${t.reason} IN ('user_request', 'operator')`),
    accountDeletionsDeletedAtIdx: index("idx_account_deletions_deleted_at").on(t.deletedAt),
  }),
);

export type AccountDeletionRow = typeof accountDeletions.$inferSelect;

/**
 * Voice embeddings still to delete from voice-service (S3-4, migration 079): enrollment ids and voice
 * sample hashes. Written in the deletion transaction; a row goes once voice-service confirms.
 */
export const pendingVoiceDeletions = pgTable(
  "pending_voice_deletions",
  {
    kind: text("kind").notNull(),
    itemId: text("item_id").notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true, mode: "date" }),
  },
  (t) => ({
    pendingVoiceDeletionsPk: primaryKey({ name: "pending_voice_deletions_pkey", columns: [t.kind, t.itemId] }),
    pendingVoiceDeletionsKindChk: check("pending_voice_deletions_kind_check", sql`${t.kind} IN ('enrollment', 'reference')`),
    pendingVoiceDeletionsItemIdFormat: check("pending_voice_deletions_item_id_format", sql`${t.itemId} ~ '^[0-9a-f]{64}$'`),
    pendingVoiceDeletionsRequestedIdx: index("idx_pending_voice_deletions_requested").on(t.requestedAt),
  }),
);

/**
 * One row per collectible a child has earned (AU-PLAY-05). Append-only and idempotent: unique on
 * (childId, itemId), so re-playing the same interaction never duplicates a find. What earns an
 * item is a specific product interaction named by shared/learn-and-play/worldProgression.ts —
 * never a score, a count, or whether the child answered correctly.
 *
 * No CHECK on item_id on purpose: the catalog lives in code and is expected to grow, and the
 * location CHECK on playtime_world_activity_ledger already shows what a value constraint here
 * would cost (a migration per catalog edit).
 */
export const playtimeWorldProgress = pgTable(
  "playtime_world_progress",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull().references(() => childProfiles.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    playtimeWorldProgressChildItemUq: uniqueIndex("playtime_world_progress_child_item_unique").on(
      t.childId,
      t.itemId,
    ),
    playtimeWorldProgressChildIdx: index("idx_playtime_world_progress_child").on(
      t.childId,
      t.occurredAt,
    ),
  }),
);

export type PlaytimeWorldProgressRow = typeof playtimeWorldProgress.$inferSelect;

/**
 * Singleton per child (AU-PLAY-05): the cosmetic choices a child has made about their own world,
 * as a map of option id -> preset value id. Only ever preset ids from
 * shared/learn-and-play/worldCustomization.ts, never free text, and never derived from how the
 * child plays. Written only while the caregiver has customization switched on.
 */
export const playtimeWorldCustomization = pgTable("playtime_world_customization", {
  childId: integer("child_id")
    .primaryKey()
    .references(() => childProfiles.id, { onDelete: "cascade" }),
  choicesJson: jsonb("choices_json").$type<Record<string, string>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
});

export type PlaytimeWorldCustomizationRow = typeof playtimeWorldCustomization.$inferSelect;

/**
 * Caregiver-initiated reset of a child's Playtime world (AU-PLAY-05). Modelled on
 * carePlanReplaceAudit: a destructive write is never anonymous, so actor_user_id is NOT NULL and
 * the storage layer refuses a reset without one. Records what was removed, not what it was worth.
 */
export const playtimeWorldResetAudit = pgTable(
  "playtime_world_reset_audit",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id")
      .notNull()
      .references(() => childProfiles.id, { onDelete: "cascade" }),
    // No foreign key (as carePlanReplaceAudit): the record outlives the actor's account.
    actorUserId: integer("actor_user_id").notNull(),
    priorItemCount: integer("prior_item_count").notNull(),
    priorCustomizationCount: integer("prior_customization_count").notNull(),
    resetAt: timestamp("reset_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    playtimeWorldResetAuditChildIdx: index("idx_playtime_world_reset_audit_child").on(
      t.childId,
      t.resetAt,
    ),
  }),
);

export type PlaytimeWorldResetAuditRow = typeof playtimeWorldResetAudit.$inferSelect;

export const lapThemePreference = pgTable("lap_theme_preference", {
  childId: integer("child_id")
    .primaryKey()
    .references(() => childProfiles.id, { onDelete: "cascade" }),
  override: text("override").$type<"auto" | "train_station" | "dino_dig">().notNull().default("auto"),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedByUserId: integer("updated_by_user_id").references(() => users.id),
}, (t) => ({
  // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
  lapThemePreferenceOverrideCheck: check("lap_theme_preference_override_check", sql`${t.override} IN ('auto', 'train_station', 'dino_dig')`),
}));

export type LapThemePreferenceRow = typeof lapThemePreference.$inferSelect;

export const lapThemePrefAudit = pgTable(
  "lap_theme_pref_audit",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id")
      .notNull()
      .references(() => childProfiles.id, { onDelete: "cascade" }),
    actorUserId: integer("actor_user_id").references(() => users.id),
    actorRole: text("actor_role").$type<"caregiver">().notNull(),
    previousOverride: text("previous_override"),
    newOverride: text("new_override"),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    lapThemePrefAuditChildIdx: index("idx_lap_theme_pref_audit_child").on(t.childId, t.occurredAt),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    lapThemePrefAuditActorRoleCheck: check("lap_theme_pref_audit_actor_role_check", sql`${t.actorRole} = 'caregiver'`),
  }),
);

export type LapThemePrefAuditRow = typeof lapThemePrefAudit.$inferSelect;

export const syntheticAccountStatusSchema = z.enum(["idle", "leased", "failed", "quarantine"]);
export type SyntheticAccountStatus = z.infer<typeof syntheticAccountStatusSchema>;

export const syntheticAccounts = pgTable(
  "synthetic_accounts",
  {
    id: serial("id").primaryKey(),
    publicId: text("public_id").notNull().unique(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    persona: text("persona").$type<"new_caregiver" | "returning" | "power_user" | "therapist" | "disposable">().notNull(),
    environment: text("environment").notNull().default("staging"),
    status: text("status").$type<SyntheticAccountStatus>().notNull().default("idle"),
    leaseUntil: timestamp("lease_until", { withTimezone: true, mode: "date" }),
    lastRunAt: timestamp("last_run_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    syntheticAccountsUserUq: uniqueIndex("synthetic_accounts_user_id_unique").on(t.userId),
    syntheticAccountsPersonaIdx: index("idx_synthetic_accounts_persona_status").on(t.persona, t.status),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    syntheticAccountsPublicIdCheck: check("synthetic_accounts_public_id_check", sql`${t.publicId} ~ '^SU-[0-9]{3}$'`),
    syntheticAccountsStatusCheck: check("synthetic_accounts_status_check", sql`${t.status} IN ('idle', 'leased', 'failed', 'quarantine')`),
  }),
);

export type SyntheticAccountRow = typeof syntheticAccounts.$inferSelect;
export type InsertSyntheticAccount = typeof syntheticAccounts.$inferInsert;
/** Plan Part 5 / RAG-2 (migration 081): Postgres full-text vector. */
const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

/** RAG-2: a source and its permission. Nothing is ingested or retrieved unless granted and not past review. */
export const ragSources = pgTable(
  "rag_sources",
  {
    sourceId: text("source_id").primaryKey(),
    title: text("title").notNull(),
    publisher: text("publisher").notNull(),
    url: text("url"),
    licence: text("licence").notNull(),
    permissionStatus: text("permission_status").$type<"granted" | "pending" | "refused">().notNull().default("pending"),
    permissionRef: text("permission_ref"),
    perspective: text("perspective").$type<"organizational" | "professional" | "autistic_led">().notNull(),
    reviewDue: date("review_due").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    ragSourcesPermissionStatus: check(
      "rag_sources_permission_status",
      sql`${t.permissionStatus} IN ('granted', 'pending', 'refused')`,
    ),
    ragSourcesGrantedHasRef: check(
      "rag_sources_granted_has_ref",
      sql`${t.permissionStatus} <> 'granted' OR ${t.permissionRef} IS NOT NULL`,
    ),
    ragSourcesPerspective: check(
      "rag_sources_perspective",
      sql`${t.perspective} IN ('organizational', 'professional', 'autistic_led')`,
    ),
  }),
);
export type RagSource = typeof ragSources.$inferSelect;

/** RAG-2: one passage of original source text with its provenance. */
export const ragChunks = pgTable(
  "rag_chunks",
  {
    id: serial("id").primaryKey(),
    evidenceId: text("evidence_id").notNull(),
    sourceId: text("source_id")
      .notNull()
      .references(() => ragSources.sourceId, { onDelete: "cascade" }),
    section: text("section"),
    passage: text("passage").notNull(),
    sourceUrl: text("source_url"),
    publicationDate: date("publication_date"),
    limitations: text("limitations"),
    ingestedAt: timestamp("ingested_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    tsv: tsvector("tsv").generatedAlwaysAs(
      sql`to_tsvector('english', coalesce(section, '') || ' ' || passage)`,
    ),
  },
  (t) => ({
    ragChunksEvidenceId: uniqueIndex("rag_chunks_evidence_id").on(t.evidenceId),
    ragChunksTsv: index("rag_chunks_tsv").using("gin", t.tsv),
  }),
);
export type RagChunk = typeof ragChunks.$inferSelect;

/** RAG-2: a tag tying a passage to a BLM id; retrievable only once a person approved it. */
export const ragChunkTags = pgTable(
  "rag_chunk_tags",
  {
    id: serial("id").primaryKey(),
    chunkId: integer("chunk_id")
      .notNull()
      .references(() => ragChunks.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"intervention" | "pattern" | "caution" | "barriers" | "caregiver_tips">().notNull(),
    value: text("value").notNull(),
    status: text("status").$type<"proposed" | "approved" | "rejected">().notNull().default("proposed"),
    approvedBy: text("approved_by"),
    approvedOn: date("approved_on"),
  },
  (t) => ({
    ragChunkTagsUnique: uniqueIndex("rag_chunk_tags_unique").on(t.chunkId, t.kind, t.value),
    ragChunkTagsLookup: index("rag_chunk_tags_lookup").on(t.kind, t.value).where(sql`status = 'approved'`),
    ragChunkTagsKind: check(
      "rag_chunk_tags_kind",
      sql`${t.kind} IN ('intervention', 'pattern', 'caution', 'barriers', 'caregiver_tips')`,
    ),
    ragChunkTagsStatus: check("rag_chunk_tags_status", sql`${t.status} IN ('proposed', 'approved', 'rejected')`),
    ragChunkTagsApprovedBy: check(
      "rag_chunk_tags_approved_by",
      sql`${t.status} <> 'approved' OR (${t.approvedBy} IS NOT NULL AND ${t.approvedOn} IS NOT NULL)`,
    ),
  }),
);
export type RagChunkTag = typeof ragChunkTags.$inferSelect;

/**
 * A reviewer-checked statement connecting one source passage to the BLM concepts it discusses.
 * Claims explain the evidence around a recommendation; they are never inputs to BLM scoring or ordering.
 */
export const ragEvidenceClaims = pgTable(
  "rag_evidence_claims",
  {
    id: serial("id").primaryKey(),
    chunkId: integer("chunk_id")
      .notNull()
      .references(() => ragChunks.id, { onDelete: "cascade" }),
    relationship: text("relationship")
      .$type<"supports" | "limits" | "contextualizes" | "contradicts">()
      .notNull(),
    interventionId: text("intervention_id").notNull(),
    /** A BLM pattern id, or `*` when the claim applies to the intervention generally. */
    patternId: text("pattern_id").notNull().default("*"),
    claimText: text("claim_text").notNull(),
    ageGroups: jsonb("age_groups").$type<string[]>().notNull().default([]),
    communicationMethods: jsonb("communication_methods").$type<string[]>().notNull().default([]),
    limitations: text("limitations"),
    safetyConsiderations: jsonb("safety_considerations").$type<string[]>().notNull().default([]),
    contextualInformation: text("contextual_information"),
    /** Who proposed the claim; they can't also approve it (owner review of #278). */
    proposedBy: text("proposed_by").notNull(),
    status: text("status").$type<"proposed" | "approved" | "rejected">().notNull().default("proposed"),
    reviewedBy: text("reviewed_by"),
    reviewerRole: text("reviewer_role").$type<"behavior_clinical" | "slp_aac" | "multidisciplinary">(),
    reviewedOn: date("reviewed_on"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    ragEvidenceClaimsUnique: uniqueIndex("rag_evidence_claims_unique").on(
      t.chunkId,
      t.relationship,
      t.interventionId,
      t.patternId,
    ),
    ragEvidenceClaimsLookup: index("rag_evidence_claims_lookup")
      .on(t.interventionId, t.patternId, t.relationship)
      .where(sql`status = 'approved'`),
    ragEvidenceClaimsRelationship: check(
      "rag_evidence_claims_relationship",
      sql`${t.relationship} IN ('supports', 'limits', 'contextualizes', 'contradicts')`,
    ),
    ragEvidenceClaimsStatus: check(
      "rag_evidence_claims_status",
      sql`${t.status} IN ('proposed', 'approved', 'rejected')`,
    ),
    ragEvidenceClaimsReviewed: check(
      "rag_evidence_claims_reviewed",
      sql`${t.status} = 'proposed' OR (${t.reviewedBy} IS NOT NULL AND ${t.reviewerRole} IS NOT NULL AND ${t.reviewedOn} IS NOT NULL)`,
    ),
    ragEvidenceClaimsNotSelfApproved: check(
      "rag_evidence_claims_not_self_approved",
      sql`${t.status} = 'proposed' OR lower(trim(${t.reviewedBy})) <> lower(trim(${t.proposedBy}))`,
    ),
    ragEvidenceClaimsReviewerRole: check(
      "rag_evidence_claims_reviewer_role",
      sql`${t.reviewerRole} IS NULL OR ${t.reviewerRole} IN ('behavior_clinical', 'slp_aac', 'multidisciplinary')`,
    ),
    // F-24 / D5: declared to match migration 090 (same names and definitions), so db:push creates them.
    ragEvidenceClaimsAgeGroupsArray: check("rag_evidence_claims_age_groups_array", sql`jsonb_typeof(${t.ageGroups}) = 'array'`),
    ragEvidenceClaimsClaimText: check("rag_evidence_claims_claim_text", sql`length(trim(${t.claimText})) > 0`),
    ragEvidenceClaimsCommunicationMethodsArray: check("rag_evidence_claims_communication_methods_array", sql`jsonb_typeof(${t.communicationMethods}) = 'array'`),
    ragEvidenceClaimsSafetyConsiderationsArray: check("rag_evidence_claims_safety_considerations_array", sql`jsonb_typeof(${t.safetyConsiderations}) = 'array'`),
  }),
);
export type RagEvidenceClaim = typeof ragEvidenceClaims.$inferSelect;

/** Plan 5.F F-3: a caregiver's mark on a passage. Child-linked; one household counts once per passage per week. */
export const evidenceFeedback = pgTable(
  "evidence_feedback",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id")
      .notNull()
      .references(() => childProfiles.id, { onDelete: "cascade" }),
    householdId: integer("household_id").notNull(),
    evidenceId: text("evidence_id").notNull(),
    interventionId: text("intervention_id").notNull(),
    helpful: boolean("helpful").notNull(),
    weekStart: date("week_start").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    evidenceFeedbackHouseholdWeek: uniqueIndex("evidence_feedback_household_week").on(
      t.householdId,
      t.evidenceId,
      t.interventionId,
      t.weekStart,
    ),
    evidenceFeedbackHouseholdCreated: index("evidence_feedback_household_created").on(t.householdId, t.createdAt),
  }),
);
export type EvidenceFeedbackRow = typeof evidenceFeedback.$inferSelect;

/** Plan 5.F F-3: versioned, smoothed passage weights (aggregate, no ids); computed in shadow. */
export const evidenceWeights = pgTable(
  "evidence_weights",
  {
    version: integer("version").notNull(),
    interventionId: text("intervention_id").notNull(),
    evidenceId: text("evidence_id").notNull(),
    score: doublePrecision("score").notNull(),
    households: integer("households").notNull(),
    swingReview: boolean("swing_review").notNull().default(false),
    computedAt: timestamp("computed_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    evidenceWeightsPk: primaryKey({ columns: [t.version, t.interventionId, t.evidenceId] }),
  }),
);
export type EvidenceWeightRow = typeof evidenceWeights.$inferSelect;
