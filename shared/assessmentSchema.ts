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
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const assessmentPgSchema = pgSchema("assessment");

export type AssessmentDomainScores = {
  communication: number;
  social: number;
  adaptive: number;
  play: number;
  physical?: number;
  advanced?: number;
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

export const itemBankStatusSchema = z.enum(["draft", "calibrated", "retired"]);
export type ItemBankStatus = z.infer<typeof itemBankStatusSchema>;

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
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  },
  (t) => ({
    itemBankDomainIdx: index("idx_item_bank_domain").on(t.domain),
    itemBankStatusIdx: index("idx_item_bank_status").on(t.status),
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
