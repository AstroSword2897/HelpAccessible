/**
 * Assessment schema tables (PostgreSQL schema: assessment).
 * RFC: docs/adr/009-assessment-schema-extraction.md
 */
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  serial,
  smallint,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { answeredAssessmentItemResponsesSchema } from "./assessment/itemResponses";

export const assessmentPgSchema = pgSchema("assessment");

/** 1–3 per area; null = not scored (too few answers, skill check v2). Never read null or 0 as "lowest". */
export type AssessmentDomainScores = {
  communication: number | null;
  social: number | null;
  adaptive: number | null;
  play: number | null;
  physical?: number | null;
  advanced?: number | null;
};

export const skillDomainSchema = z.enum([
  "communication",
  "self-regulation",
  "social",
  "adaptive",
  "academic",
  "motor",
]);
export type SkillDomain = z.infer<typeof skillDomainSchema>;

export const promptLevelSchema = z.enum(["full", "partial", "gesture", "independent"]);
export type PromptLevel = z.infer<typeof promptLevelSchema>;

export type Familiarity = "known" | "novel";

export const itemBankStatusSchema = z.enum(["draft", "calibrated", "retired", "provisional"]);
export type ItemBankStatus = z.infer<typeof itemBankStatusSchema>;

/**
 * Invariant A: shadow_scores must never appear on skill-assessment HTTP responses.
 * Invariant B: assessment_responses has no child-identifying columns.
 */
export const itemBank = assessmentPgSchema.table(
  "item_bank",
  {
    id: serial("id").primaryKey(),
    itemKey: text("item_key").notNull().unique(),
    itemText: text("item_text").notNull(),
    domain: text("domain").notNull(),
    discriminationA: numeric("discrimination_a", { precision: 6, scale: 4 }).notNull(),
    difficultyB: numeric("difficulty_b", { precision: 6, scale: 4 }).notNull(),
    guessingC: numeric("guessing_c", { precision: 5, scale: 4 }).notNull(),
    status: text("status").$type<ItemBankStatus>().notNull().default("draft"),
    calibrationRef: text("calibration_ref"),
    itemCode: text("item_code"),
    version: integer("version").notNull().default(1),
    subdomain: text("subdomain"),
    contentVersion: text("content_version"),
    model: text("model").notNull().default("rasch_pcm"),
    stepThresholds: numeric("step_thresholds", { precision: 6, scale: 4 }).array(),
    activeFrom: timestamp("active_from", { withTimezone: true, mode: "date" }),
    retiredAt: timestamp("retired_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    itemBankDomainIdx: index("idx_item_bank_domain").on(t.domain),
    itemBankStatusIdx: index("idx_item_bank_status").on(t.status),
    itemBankCodeVersionIdx: index("uq_item_bank_code_version").on(t.itemCode, t.version),
  }),
);

export const itemBank3plSchema = z.object({
  itemKey: z.string().min(2).max(80),
  itemText: z.string().min(4).max(2000),
  domain: skillDomainSchema,
  discriminationA: z.number().positive(),
  difficultyB: z.number(),
  guessingC: z.number().min(0).lt(1),
  status: itemBankStatusSchema.optional(),
  calibrationRef: z.string().max(200).optional(),
});

export type ItemBankRow = typeof itemBank.$inferSelect;

export const skillAssessments = assessmentPgSchema.table(
  "skill_assessments",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    domainScores: jsonb("domain_scores").$type<AssessmentDomainScores>().notNull(),
    supportLevel: integer("support_level").notNull(),
    recommendedComplexity: integer("recommended_complexity").notNull().default(1),
    freeResponseData: jsonb("free_response_data").$type<Record<string, string>>(),
    /** Derived by the server from the child's date of birth when saved (migration 089); never client-supplied. */
    ageMonths: smallint("age_months"),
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

/** Optional item-level capture payload (Invariant B: itemCode + response only). */
// Defined in a database-free module so the assessment-service image can validate submissions without drizzle-orm.
export { assessmentItemResponseInputSchema, answeredAssessmentItemResponsesSchema } from "./assessment/itemResponses";

/** Skill check notes: one per area, `<area>-performance`, at most 500 characters (docs/assessment/SKILL_CHECK_V2.md). */
export const SKILL_CHECK_NOTE_MAX_CHARS = 500;
const SKILL_CHECK_NOTE_KEYS: ReadonlySet<string> = new Set([
  "communication-performance",
  "social-performance",
  "adaptive-performance",
  "play-performance",
  "physical-performance",
  "advanced-performance",
]);

export const submitSkillAssessmentInputSchema = insertSkillAssessmentSchema
  .omit({ ageMonths: true })
  .extend({
    // Answered items only (age-skipped and "Not sure" left out); unknown or repeated codes refused.
    itemResponses: answeredAssessmentItemResponsesSchema,
    freeResponseData: z
      // Key check by refine, not an enum key schema: zod 4 makes enum-keyed records exhaustive.
      .record(z.string(), z.string().max(SKILL_CHECK_NOTE_MAX_CHARS))
      .refine((notes) => Object.keys(notes).every((key) => SKILL_CHECK_NOTE_KEYS.has(key)), {
        message: "Notes are allowed only per area",
      })
      .nullable()
      .optional(),
  });

export type SkillAssessment = typeof skillAssessments.$inferSelect;
export type InsertSkillAssessment = z.infer<typeof insertSkillAssessmentSchema>;
export type SubmitSkillAssessmentInput = z.infer<typeof submitSkillAssessmentInputSchema>;

/**
 * Invariant B: no child_id / PII — only skill_assessment_id + item refs + response.
 */
export const assessmentResponses = assessmentPgSchema.table(
  "assessment_responses",
  {
    id: serial("id").primaryKey(),
    skillAssessmentId: integer("skill_assessment_id").notNull(),
    itemBankId: integer("item_bank_id").notNull(),
    itemCode: text("item_code").notNull(),
    itemVersion: integer("item_version").notNull(),
    response: integer("response").notNull(),
    respondedAt: timestamp("responded_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    assessmentResponsesSaIdx: index("idx_assessment_responses_sa").on(t.skillAssessmentId),
  }),
);

export type AssessmentResponseRow = typeof assessmentResponses.$inferSelect;

/**
 * Invariant A: never returned on skill-assessment GET/POST routes.
 */
export const shadowScores = assessmentPgSchema.table(
  "shadow_scores",
  {
    id: serial("id").primaryKey(),
    skillAssessmentId: integer("skill_assessment_id").notNull(),
    model: text("model").notNull(),
    estimatorVersion: text("estimator_version").notNull(),
    cutpointVersion: text("cutpoint_version").notNull(),
    theta: numeric("theta", { precision: 12, scale: 6 }),
    standardError: numeric("standard_error", { precision: 12, scale: 6 }),
    itemsUsed: integer("items_used").notNull().default(0),
    provisionalItemsUsed: integer("provisional_items_used").notNull().default(0),
    estimatorStatus: text("estimator_status").notNull(),
    shadowSupportLevel: integer("shadow_support_level"),
    deterministicSupportLevel: integer("deterministic_support_level"),
    deterministicRecomputedSupportLevel: integer("deterministic_recomputed_support_level"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    shadowScoresSaIdx: index("idx_shadow_scores_sa").on(t.skillAssessmentId),
  }),
);

export type ShadowScoreRow = typeof shadowScores.$inferSelect;

export const skillTargets = assessmentPgSchema.table(
  "skill_targets",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    domain: text("domain").$type<SkillDomain>().notNull(),
    label: text("label").notNull(),
    masteryCriteriaJson: jsonb("mastery_criteria_json")
      .$type<{ consecutiveSessions: number; accuracyThreshold: number; promptLevel: PromptLevel }>()
      .notNull(),
    maintainedSince: timestamp("maintained_since", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "date" }),
  },
  (t) => ({
    skillTargetsChildIdIdx: index("idx_skill_targets_child_id").on(t.childId),
  }),
);

export const skillSessionLogs = assessmentPgSchema.table(
  "skill_session_logs",
  {
    id: serial("id").primaryKey(),
    childId: integer("child_id").notNull(),
    skillTargetId: integer("skill_target_id").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
    promptLevel: text("prompt_level").$type<PromptLevel>().notNull().default("full"),
    responseCorrect: boolean("response_correct").notNull(),
    settingFamiliarity: text("setting_familiarity").$type<Familiarity>().notNull().default("known"),
    personFamiliarity: text("person_familiarity").$type<Familiarity>().notNull().default("known"),
    reinforcerUsed: text("reinforcer_used"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    skillSessionLogsChildIdIdx: index("idx_skill_session_logs_child_id").on(t.childId),
    skillSessionLogsTargetIdx: index("idx_skill_session_logs_skill_target_id").on(t.skillTargetId),
  }),
);

export type SkillTargetRow = typeof skillTargets.$inferSelect;
export type SkillSessionLogRow = typeof skillSessionLogs.$inferSelect;

/** 3PL probability helper (for future scoring engine). */
export function threePlProbability(theta: number, a: number, b: number, c: number): number {
  const exp = Math.exp(a * (theta - b));
  return c + (1 - c) * (exp / (1 + exp));
}
