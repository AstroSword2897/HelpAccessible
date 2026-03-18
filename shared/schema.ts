import { pgTable, text, serial, integer, boolean, timestamp, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export type SensoryPreferences = {
  sound: boolean;
  vibration: boolean;
  visualFeedback: boolean;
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
export const insertPromptSchema = createInsertSchema(prompts).omit({ id: true });

export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type ChildProfile = typeof childProfiles.$inferSelect;
export type InsertChildProfile = z.infer<typeof insertChildProfileSchema>;
export type SessionLog = typeof sessionLogs.$inferSelect;
export type InsertSessionLog = z.infer<typeof insertSessionLogSchema>;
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