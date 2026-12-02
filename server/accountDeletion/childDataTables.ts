/**
 * Every table in the schemas the app can write, classified by what account deletion does with it
 * (S3-3; docs/backlog/S3-3-account-deletion.md §2, §3). A system test reads information_schema and
 * fails unless every table is listed exactly once here, so a new table can't be added without
 * deciding what deleting an account does to it.
 */

export type DeletableSchema = "public" | "assessment" | "aac";

export interface KeyedTable {
  schema: DeletableSchema;
  table: string;
}

/** Rows keyed by `child_id`: deleted for every child the account owns. */
export const CHILD_ID_TABLES: readonly KeyedTable[] = [
  // S3-4: 053 copies every Talk tap here (dual-write); 077 lets the app role delete them.
  { schema: "aac", table: "child_board_settings" },
  { schema: "aac", table: "tablet_events" },
  { schema: "assessment", table: "skill_assessments" },
  { schema: "assessment", table: "skill_session_logs" },
  { schema: "assessment", table: "skill_targets" },
  { schema: "public", table: "adaptive_audit_events" },
  { schema: "public", table: "adaptive_events" },
  { schema: "public", table: "adaptive_state_checkpoints" },
  { schema: "public", table: "adaptive_state_current" },
  { schema: "public", table: "adaptive_state_snapshots" },
  { schema: "public", table: "behavior_apply_idempotency" },
  { schema: "public", table: "behavior_events" },
  { schema: "public", table: "care_plan_items" },
  { schema: "public", table: "care_plan_replace_audit" },
  { schema: "public", table: "caregiver_outcome_reports" }, // consolidation package 4: caregiver reports on ideas
  { schema: "public", table: "evidence_feedback" }, // plan 5.F F-3: caregiver marks on passages
  { schema: "public", table: "child_mode_locks" },
  { schema: "public", table: "child_screen_time_usage" },
  { schema: "public", table: "communication_messages" },
  { schema: "public", table: "crisis_events" },
  { schema: "public", table: "crisis_signal_snapshots" },
  { schema: "public", table: "crisis_suppression_rules" },
  { schema: "public", table: "functional_support_events" },
  { schema: "public", table: "functional_support_plans" },
  { schema: "public", table: "instructional_decisions" },
  { schema: "public", table: "instructional_review_queue" },
  { schema: "public", table: "intervention_completions" },
  { schema: "public", table: "lap_star_ledger" },
  { schema: "public", table: "lap_theme_pref_audit" },
  { schema: "public", table: "lap_theme_preference" },
  { schema: "public", table: "learner_profile" },
  { schema: "public", table: "outcome_snapshots" },
  { schema: "public", table: "playtime_sessions" },
  { schema: "public", table: "playtime_settings" },
  { schema: "public", table: "playtime_settings_070_audit" },
  { schema: "public", table: "playtime_world_activity_ledger" },
  { schema: "public", table: "playtime_world_customization" },
  { schema: "public", table: "playtime_world_progress" },
  { schema: "public", table: "playtime_world_reset_audit" },
  { schema: "public", table: "playtime_world_visit" },
  { schema: "public", table: "pronunciation_overrides" },
  { schema: "public", table: "repair_events" },
  { schema: "public", table: "session_logs" },
  { schema: "public", table: "tablet_events" },
  { schema: "public", table: "voice_enrollments" }, // VERIFY-2, migration 074: one row per child
  { schema: "public", table: "voice_usage_events" },
] as const;

/**
 * Tables with no child column that still hold account data, each deleted by its own rule in
 * server/storage/db/accountDeletion.ts.
 */
export const SPECIAL_RULE_TABLES: readonly string[] = [
  "child_profiles", // the children themselves
  "crisis_alert_deliveries", // by crisis event of the child, and by recipient user
  "email_deliveries", // by user (FK cascade, deleted explicitly)
  "email_delivery_events", // by the user's deliveries (FK is SET NULL)
  "mail_attachments", // via the user's mail messages
  "mail_messages", // via the user's mailboxes and connections
  "mail_provider_connections", // by user (FK is SET NULL)
  "mail_sync_cursors", // via the user's mailboxes
  "mailboxes", // by user (FK is SET NULL)
  "outbox_events", // by payload.childId
  "parental_controls", // by user
  "password_reset_otps", // by user
  "password_reset_tokens", // by user
  "partner_response_events", // via functional_support_events
  "sessions", // by user
  "synthetic_accounts", // by user
  "therapist_access_log", // by child, and by therapist: no row survives the therapist it names (owner, 2026-10-16)
  "therapist_child_links", // by child, caregiver or therapist
  "therapist_invites", // by child, caregiver or therapist
  "therapist_reviews", // package 5: by child, and by therapist (a reviewed row names its therapist; as the access log)
  "users", // the account
  "assessment.assessment_responses", // via skill_assessments (FK cascade)
  "assessment.shadow_scores", // via skill_assessments (FK cascade)
] as const;

/**
 * Special-rule tables that also carry child_id: deleted by child, and by the therapist (or caregiver) they name.
 * The S3-3 drift guard reads this list, so a new dual-key table is added here once.
 */
export const DELETED_BY_CHILD_AND_THERAPIST: readonly string[] = [
  "therapist_access_log",
  "therapist_child_links",
  "therapist_invites",
  "therapist_reviews",
] as const;

/** Tables that hold no account or child data: content, configuration, or an operator's inbox. */
export const NON_ACCOUNT_TABLES: readonly string[] = [
  "aac.boards", // AAC catalog content
  "aac.phrases", // AAC catalog content
  "aac.tiles", // AAC catalog content
  "assessment.item_bank", // assessment content
  "data_migration_markers",
  "data_retention_policies",
  "email_inbox_messages", // operator test inbox, not tied to an account
  "prompts", // learning content
  "voice_system_events", // system events, no child or user column
  "schema_migrations", // migration ledger (scripts/migrate.sh); absent where migrations ran by hand
  "pending_object_deletions", // object keys awaiting deletion after an account is gone; no account column
  "account_deletions", // S3-4 tombstone: ids of deleted accounts and their children; must outlive them
  "pending_voice_deletions", // S3-4: voice-service embeddings awaiting deletion; content hashes, no account column
  "rag_sources", // RAG-2: evidence sources and their permission; no account data
  "rag_chunks", // RAG-2: source passages; no account data
  "rag_chunk_tags", // RAG-2: passage tags and who approved them; no account data
  "rag_evidence_claims", // RAG evidence context and reviewer decisions; no child or account data
  "evidence_weights", // plan 5.F F-3: aggregate passage weights; no ids
  "rule_effectiveness_weekly", // plan 2.2: counts per rule and week, no child or household ids
  "rule_effectiveness_flags", // plan 2.2: review flags with aggregate metrics, no ids
] as const;

/**
 * Listed tables a database may legitimately not have: the migration ledger is created by
 * scripts/migrate.sh, not by drizzle push. No child-keyed table is optional.
 */
export const OPTIONAL_TABLES: readonly string[] = ["schema_migrations"] as const;

/**
 * Schemas the app role cannot delete from. mlplatform is written by the ETL role, and the app doesn't
 * feed it yet. (aac was here until S3-4: its child rows are now deleted with the account. Deletion is
 * still refused while AAC_VIA_SERVICE is on, as aac-service then keeps taps in its own store.)
 */
export const UNREACHABLE_SCHEMAS: readonly string[] = ["mlplatform"] as const;

/** Qualified name used by the drift test: "table" in public, "schema.table" elsewhere. */
export function qualifiedTableName(t: KeyedTable): string {
  return t.schema === "public" ? t.table : `${t.schema}.${t.table}`;
}
