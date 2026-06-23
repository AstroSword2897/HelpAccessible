import { db, isDatabaseConfigured } from "./db";
import {
  childProfiles,
  sessionLogs,
  adaptiveAuditEvents,
  adaptiveStateSnapshots,
  voiceSystemEvents,
  voiceUsageEvents,
  prompts,
  skillAssessments,
  users,
  sessions,
  passwordResetTokens,
  passwordResetOtps,
  type InsertChildProfile,
  type InsertSessionLog,
  type InsertAdaptiveAuditEventRow,
  type InsertAdaptiveStateSnapshotRow,
  type InsertVoiceSystemEvent,
  type InsertVoiceUsageEvent,
  type InsertPrompt,
  type InsertSkillAssessment,
  type InsertUser,
  type InsertSession,
  type ChildProfile,
  type SessionLog,
  type AdaptiveAuditEventRow,
  type AdaptiveStateSnapshotRow,
  type VoiceSystemEvent,
  type VoiceSystemSummary,
  type VoiceUsageEvent,
  type VoiceUsageSummary,
  type Prompt,
  type SkillAssessment,
  type User,
  type Session,
  type UpdateChildProfileRequest,
  type AssessmentDomainScores,
  type CommunicationBoardSettings,
} from "@shared/schema";
import { desc, eq } from "drizzle-orm";
import { lt } from "drizzle-orm";
import { hashToken } from "./security/token";
import type { AdaptiveAuditEntry, AdaptiveStateSnapshot } from "@shared/adaptive/snapshots";

export interface IStorage {
  getChildProfile(id: number): Promise<ChildProfile | undefined>;
  updateChildProfile(id: number, profile: UpdateChildProfileRequest): Promise<ChildProfile | undefined>;
  createChildProfile(profile: InsertChildProfile): Promise<ChildProfile>;
  getChildProfilesByUserId(userId: number): Promise<ChildProfile[]>;

  createUser(user: InsertUser): Promise<User>;
  createUserWithChildAndSession(args: {
    user: InsertUser;
    childProfile: Omit<InsertChildProfile, "userId">;
    session: InsertSession;
  }): Promise<{ user: User; childProfile: ChildProfile; session: Session }>;
  updateUser(id: number, updates: { name?: string; passwordHash?: string }): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUserById(id: number): Promise<User | undefined>;
  createSession(session: InsertSession): Promise<Session>;
  getSessionByToken(token: string): Promise<(Session & { user: User }) | undefined>;
  deleteSession(token: string): Promise<void>;
  deleteSessionsForUser(userId: number): Promise<void>;
  deleteExpiredSessions(now?: Date): Promise<number>;
  getFirstUser(): Promise<User | undefined>;

  deletePasswordResetTokensForUser(userId: number): Promise<void>;
  createPasswordResetToken(args: {
    userId: number;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }>;
  getPasswordResetByTokenHash(
    tokenHash: string,
  ): Promise<{ id: number; userId: number; expiresAt: Date } | undefined>;
  deletePasswordResetToken(id: number): Promise<void>;

  deletePasswordResetOtpsForUser(userId: number): Promise<void>;
  createPasswordResetOtp(args: {
    userId: number;
    otpHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }>;
  getPasswordResetOtpForUser(
    userId: number,
  ): Promise<{ id: number; otpHash: string; expiresAt: Date; attempts: number } | undefined>;
  incrementPasswordResetOtpAttempts(id: number): Promise<void>;

  createSessionLog(log: InsertSessionLog): Promise<SessionLog>;
  getSessionLogs(childId: number, limit?: number, offset?: number): Promise<SessionLog[]>;
  getSessionLogs(childId: number, options?: { limit?: number; offset?: number }): Promise<SessionLog[]>;

  createVoiceUsageEvent(event: InsertVoiceUsageEvent): Promise<VoiceUsageEvent>;
  listVoiceUsageEvents(childId: number, options?: { limit?: number; offset?: number }): Promise<VoiceUsageEvent[]>;
  getVoiceUsageSummary(childId: number, sampleEnrolled: boolean): Promise<VoiceUsageSummary>;
  createVoiceSystemEvent(event: InsertVoiceSystemEvent): Promise<VoiceSystemEvent>;
  getVoiceSystemSummary(): Promise<VoiceSystemSummary>;

  createAdaptiveStateSnapshot(row: InsertAdaptiveStateSnapshotRow): Promise<AdaptiveStateSnapshotRow>;
  getLatestAdaptiveStateSnapshot(childId: number): Promise<AdaptiveStateSnapshot | undefined>;
  listAdaptiveStateSnapshots(childId: number, options?: { limit?: number; offset?: number }): Promise<AdaptiveStateSnapshot[]>;
  createAdaptiveAuditEvent(row: InsertAdaptiveAuditEventRow): Promise<AdaptiveAuditEventRow>;
  listAdaptiveAuditEvents(childId: number, options?: { limit?: number; offset?: number }): Promise<AdaptiveAuditEntry[]>;
  
  getPrompts(): Promise<Prompt[]>;
  createPrompt(prompt: InsertPrompt): Promise<Prompt>;

  getLatestSkillAssessment(childId: number): Promise<SkillAssessment | undefined>;
  createSkillAssessment(assessment: InsertSkillAssessment): Promise<SkillAssessment>;
}

function requireDatabase() {
  if (!db) {
    throw new Error("Database is not configured.");
  }

  return db;
}

function percentile(values: number[], pct: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return sorted[idx] ?? null;
}

function summarizeVoiceUsageEvents(
  events: VoiceUsageEvent[],
  sampleEnrolled: boolean,
): VoiceUsageSummary {
  const providerCounts: VoiceUsageSummary["providerCounts"] = {
    browser: 0,
    server: 0,
    unknown: 0,
  };
  let requestCount = 0;
  let successCount = 0;
  let failureCount = 0;
  let fallbackCount = 0;
  let lastEventAt: Date | null = null;
  const serverLatencies: number[] = [];

  for (const event of events) {
    providerCounts[event.provider] = (providerCounts[event.provider] ?? 0) + 1;
    if (event.eventType === "tts_requested") requestCount += 1;
    if (event.eventType === "tts_succeeded") successCount += 1;
    if (event.eventType === "tts_failed") failureCount += 1;
    if (event.eventType === "fallback_used") fallbackCount += 1;
    if (event.provider === "server" && event.latencyMs != null && event.eventType === "tts_succeeded") {
      serverLatencies.push(event.latencyMs);
    }
    if (!lastEventAt || new Date(event.createdAt) > lastEventAt) {
      lastEventAt = new Date(event.createdAt);
    }
  }

  return {
    sampleEnrolled,
    requestCount,
    successCount,
    failureCount,
    fallbackCount,
    providerCounts,
    serverLatencyP50Ms: percentile(serverLatencies, 50),
    serverLatencyP95Ms: percentile(serverLatencies, 95),
    lastEventAt,
  };
}

function summarizeVoiceSystemEvents(events: VoiceSystemEvent[]): VoiceSystemSummary {
  let requestCompletedCount = 0;
  let providerUnavailableCount = 0;
  let upstreamFailureCount = 0;
  let consentBlockedCount = 0;
  let streamFailedCount = 0;
  let lastEventAt: Date | null = null;
  const serverLatencies: number[] = [];

  for (const event of events) {
    if (event.eventType === "request_completed") requestCompletedCount += 1;
    if (event.eventType === "provider_unavailable") providerUnavailableCount += 1;
    if (event.eventType === "upstream_failed") upstreamFailureCount += 1;
    if (event.eventType === "consent_blocked") consentBlockedCount += 1;
    if (event.eventType === "stream_failed") streamFailedCount += 1;
    if (event.eventType === "request_completed" && event.latencyMs != null) {
      serverLatencies.push(event.latencyMs);
    }
    if (!lastEventAt || new Date(event.createdAt) > lastEventAt) {
      lastEventAt = new Date(event.createdAt);
    }
  }

  return {
    requestCompletedCount,
    providerUnavailableCount,
    upstreamFailureCount,
    consentBlockedCount,
    streamFailedCount,
    serverLatencyP50Ms: percentile(serverLatencies, 50),
    serverLatencyP95Ms: percentile(serverLatencies, 95),
    lastEventAt,
  };
}

export class DatabaseStorage implements IStorage {
  async getChildProfile(id: number): Promise<ChildProfile | undefined> {
    const database = requireDatabase();
    const [profile] = await database
      .select()
      .from(childProfiles)
      .where(eq(childProfiles.id, id));
    return profile;
  }

  async updateChildProfile(id: number, updates: UpdateChildProfileRequest): Promise<ChildProfile | undefined> {
    const database = requireDatabase();
    /** drizzle-zod infers jsonb nested fields as `unknown`; column type is CommunicationBoardSettings */
    const [profile] = await database
      .update(childProfiles)
      .set(updates as Partial<ChildProfile>)
      .where(eq(childProfiles.id, id))
      .returning();
    return profile;
  }

  async createChildProfile(profile: InsertChildProfile): Promise<ChildProfile> {
    const database = requireDatabase();
    const [newProfile] = await database.insert(childProfiles).values({
      ...profile,
      userId: profile.userId ?? null,
      communicationBoard: (profile.communicationBoard ?? { icons: {} }) as CommunicationBoardSettings,
    }).returning();
    return newProfile;
  }

  async getChildProfilesByUserId(userId: number): Promise<ChildProfile[]> {
    const database = requireDatabase();
    return await database.select().from(childProfiles).where(eq(childProfiles.userId, userId));
  }

  async createUser(user: InsertUser): Promise<User> {
    const database = requireDatabase();
    const [newUser] = await database.insert(users).values(user).returning();
    return newUser;
  }

  async createUserWithChildAndSession(args: {
    user: InsertUser;
    childProfile: Omit<InsertChildProfile, "userId">;
    session: InsertSession;
  }): Promise<{ user: User; childProfile: ChildProfile; session: Session }> {
    const database = requireDatabase();
    return await database.transaction(async (tx) => {
      const [newUser] = await tx.insert(users).values(args.user).returning();
      const [newChild] = await tx
        .insert(childProfiles)
        .values({
          ...args.childProfile,
          userId: newUser.id,
          communicationBoard: (args.childProfile.communicationBoard ?? { icons: {} }) as CommunicationBoardSettings,
        })
        .returning();
      const [newSession] = await tx
        .insert(sessions)
        .values({ ...args.session, userId: newUser.id, token: hashToken(args.session.token) })
        .returning();
      return { user: newUser, childProfile: newChild, session: newSession };
    });
  }

  async updateUser(id: number, updates: { name?: string; passwordHash?: string }): Promise<User | undefined> {
    const database = requireDatabase();
    const [updated] = await database.update(users).set(updates).where(eq(users.id, id)).returning();
    return updated;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const database = requireDatabase();
    const [u] = await database.select().from(users).where(eq(users.email, email.toLowerCase()));
    return u;
  }

  async getUserById(id: number): Promise<User | undefined> {
    const database = requireDatabase();
    const [u] = await database.select().from(users).where(eq(users.id, id));
    return u;
  }

  async createSession(session: InsertSession): Promise<Session> {
    const database = requireDatabase();
    const [newSession] = await database
      .insert(sessions)
      .values({ ...session, token: hashToken(session.token) })
      .returning();
    return newSession;
  }

  async getSessionByToken(token: string): Promise<(Session & { user: User }) | undefined> {
    const database = requireDatabase();
    const hashed = hashToken(token);
    const rows = await database
      .select()
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.token, hashed));
    const row = rows[0];
    if (!row) return undefined;
    const sess = row.sessions;
    if (new Date(sess.expiresAt) < new Date()) return undefined;
    return { ...sess, user: row.users };
  }

  async deleteSession(token: string): Promise<void> {
    const database = requireDatabase();
    await database.delete(sessions).where(eq(sessions.token, hashToken(token)));
  }

  async deleteSessionsForUser(userId: number): Promise<void> {
    const database = requireDatabase();
    await database.delete(sessions).where(eq(sessions.userId, userId));
  }

  async deleteExpiredSessions(now?: Date): Promise<number> {
    const database = requireDatabase();
    const cutoff = now ?? new Date();
    const result = await database
      .delete(sessions)
      .where(lt(sessions.expiresAt, cutoff))
      .returning({ id: sessions.id });
    return result.length;
  }

  async getFirstUser(): Promise<User | undefined> {
    const database = requireDatabase();
    const [u] = await database.select().from(users).limit(1);
    return u;
  }

  async deletePasswordResetTokensForUser(userId: number): Promise<void> {
    const database = requireDatabase();
    await database.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
  }

  async createPasswordResetToken(args: {
    userId: number;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }> {
    const database = requireDatabase();
    const [row] = await database
      .insert(passwordResetTokens)
      .values({
        userId: args.userId,
        tokenHash: args.tokenHash,
        expiresAt: args.expiresAt,
      })
      .returning({ id: passwordResetTokens.id });
    return row;
  }

  async getPasswordResetByTokenHash(
    tokenHash: string,
  ): Promise<{ id: number; userId: number; expiresAt: Date } | undefined> {
    const database = requireDatabase();
    const [row] = await database
      .select({
        id: passwordResetTokens.id,
        userId: passwordResetTokens.userId,
        expiresAt: passwordResetTokens.expiresAt,
      })
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.tokenHash, tokenHash));
    return row;
  }

  async deletePasswordResetToken(id: number): Promise<void> {
    const database = requireDatabase();
    await database.delete(passwordResetTokens).where(eq(passwordResetTokens.id, id));
  }

  async deletePasswordResetOtpsForUser(userId: number): Promise<void> {
    const database = requireDatabase();
    await database.delete(passwordResetOtps).where(eq(passwordResetOtps.userId, userId));
  }

  async createPasswordResetOtp(args: {
    userId: number;
    otpHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }> {
    const database = requireDatabase();
    const [row] = await database
      .insert(passwordResetOtps)
      .values({
        userId: args.userId,
        otpHash: args.otpHash,
        expiresAt: args.expiresAt,
        attempts: 0,
      })
      .returning({ id: passwordResetOtps.id });
    return row;
  }

  async getPasswordResetOtpForUser(
    userId: number,
  ): Promise<{ id: number; otpHash: string; expiresAt: Date; attempts: number } | undefined> {
    const database = requireDatabase();
    const [row] = await database
      .select({
        id: passwordResetOtps.id,
        otpHash: passwordResetOtps.otpHash,
        expiresAt: passwordResetOtps.expiresAt,
        attempts: passwordResetOtps.attempts,
      })
      .from(passwordResetOtps)
      .where(eq(passwordResetOtps.userId, userId))
      .orderBy(desc(passwordResetOtps.id))
      .limit(1);
    return row;
  }

  async incrementPasswordResetOtpAttempts(id: number): Promise<void> {
    const database = requireDatabase();
    const [row] = await database
      .select({ attempts: passwordResetOtps.attempts })
      .from(passwordResetOtps)
      .where(eq(passwordResetOtps.id, id));
    if (!row) return;
    await database
      .update(passwordResetOtps)
      .set({ attempts: row.attempts + 1 })
      .where(eq(passwordResetOtps.id, id));
  }

  async createSessionLog(log: InsertSessionLog): Promise<SessionLog> {
    const database = requireDatabase();
    const [newLog] = await database.insert(sessionLogs).values(log).returning();
    return newLog;
  }

  async getSessionLogs(
    childId: number,
    limitOrOptions?: number | { limit?: number; offset?: number },
    offsetArg?: number,
  ): Promise<SessionLog[]> {
    const database = requireDatabase();
    const options =
      typeof limitOrOptions === "number"
        ? { limit: limitOrOptions, offset: offsetArg ?? 0 }
        : limitOrOptions;
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    return await database
      .select()
      .from(sessionLogs)
      .where(eq(sessionLogs.childId, childId))
      .orderBy(desc(sessionLogs.createdAt), desc(sessionLogs.id))
      .limit(limit)
      .offset(offset);
  }

  async createVoiceUsageEvent(event: InsertVoiceUsageEvent): Promise<VoiceUsageEvent> {
    const database = requireDatabase();
    const [row] = await database.insert(voiceUsageEvents).values(event).returning();
    return row;
  }

  async listVoiceUsageEvents(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<VoiceUsageEvent[]> {
    const database = requireDatabase();
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    return await database
      .select()
      .from(voiceUsageEvents)
      .where(eq(voiceUsageEvents.childId, childId))
      .orderBy(desc(voiceUsageEvents.createdAt), desc(voiceUsageEvents.id))
      .limit(limit)
      .offset(offset);
  }

  async getVoiceUsageSummary(childId: number, sampleEnrolled: boolean): Promise<VoiceUsageSummary> {
    const database = requireDatabase();
    const rows = await database
      .select()
      .from(voiceUsageEvents)
      .where(eq(voiceUsageEvents.childId, childId));
    return summarizeVoiceUsageEvents(rows, sampleEnrolled);
  }

  async createVoiceSystemEvent(event: InsertVoiceSystemEvent): Promise<VoiceSystemEvent> {
    const database = requireDatabase();
    const [row] = await database.insert(voiceSystemEvents).values(event).returning();
    return row;
  }

  async getVoiceSystemSummary(): Promise<VoiceSystemSummary> {
    const database = requireDatabase();
    const rows = await database.select().from(voiceSystemEvents);
    return summarizeVoiceSystemEvents(rows);
  }

  async createAdaptiveStateSnapshot(
    row: InsertAdaptiveStateSnapshotRow,
  ): Promise<AdaptiveStateSnapshotRow> {
    const database = requireDatabase();
    const [created] = await database.insert(adaptiveStateSnapshots).values(row).returning();
    return created;
  }

  async getLatestAdaptiveStateSnapshot(childId: number): Promise<AdaptiveStateSnapshot | undefined> {
    const database = requireDatabase();
    const [row] = await database
      .select({ snapshot: adaptiveStateSnapshots.snapshot })
      .from(adaptiveStateSnapshots)
      .where(eq(adaptiveStateSnapshots.childId, childId))
      .orderBy(desc(adaptiveStateSnapshots.sequenceNumber), desc(adaptiveStateSnapshots.id))
      .limit(1);
    return row?.snapshot;
  }

  async listAdaptiveStateSnapshots(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<AdaptiveStateSnapshot[]> {
    const database = requireDatabase();
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const rows = await database
      .select({ snapshot: adaptiveStateSnapshots.snapshot })
      .from(adaptiveStateSnapshots)
      .where(eq(adaptiveStateSnapshots.childId, childId))
      .orderBy(desc(adaptiveStateSnapshots.sequenceNumber), desc(adaptiveStateSnapshots.id))
      .limit(limit)
      .offset(offset);
    return rows.map((row) => row.snapshot);
  }

  async createAdaptiveAuditEvent(
    row: InsertAdaptiveAuditEventRow,
  ): Promise<AdaptiveAuditEventRow> {
    const database = requireDatabase();
    const [created] = await database.insert(adaptiveAuditEvents).values(row).returning();
    return created;
  }

  async listAdaptiveAuditEvents(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<AdaptiveAuditEntry[]> {
    const database = requireDatabase();
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const rows = await database
      .select({ audit: adaptiveAuditEvents.audit })
      .from(adaptiveAuditEvents)
      .where(eq(adaptiveAuditEvents.childId, childId))
      .orderBy(desc(adaptiveAuditEvents.sequenceNumber), desc(adaptiveAuditEvents.id))
      .limit(limit)
      .offset(offset);
    return rows.map((row) => row.audit);
  }

  async getPrompts(): Promise<Prompt[]> {
    const database = requireDatabase();
    return await database.select().from(prompts).orderBy(prompts.id);
  }

  async createPrompt(prompt: InsertPrompt): Promise<Prompt> {
    const normalizedOptions = Array.from(
      prompt.options as ArrayLike<unknown>,
      (option) => String(option),
    );
    const database = requireDatabase();
    const [newPrompt] = await database
      .insert(prompts)
      .values({ ...prompt, options: normalizedOptions })
      .returning();
    return newPrompt;
  }

  async getLatestSkillAssessment(childId: number): Promise<SkillAssessment | undefined> {
    const database = requireDatabase();
    const [latest] = await database
      .select()
      .from(skillAssessments)
      .where(eq(skillAssessments.childId, childId))
      .orderBy(desc(skillAssessments.completedAt), desc(skillAssessments.id))
      .limit(1);
    return latest;
  }

  async createSkillAssessment(assessment: InsertSkillAssessment): Promise<SkillAssessment> {
    const database = requireDatabase();
    const [newAssessment] = await database
      .insert(skillAssessments)
      .values({
        ...assessment,
        domainScores: assessment.domainScores as AssessmentDomainScores,
      })
      .returning();
    return newAssessment;
  }
}

export class MemoryStorage implements IStorage {
  private childProfiles = new Map<number, ChildProfile>();
  private sessionLogs: SessionLog[] = [];
  private adaptiveStateSnapshots: AdaptiveStateSnapshot[] = [];
  private adaptiveAuditEvents: AdaptiveAuditEntry[] = [];
  private voiceUsageEvents: VoiceUsageEvent[] = [];
  private voiceSystemEvents: VoiceSystemEvent[] = [];
  private prompts: Prompt[] = [];
  private users = new Map<number, User>();
  private sessions = new Map<string, Session & { user: User }>();
  private nextChildProfileId = 1;
  private nextSessionLogId = 1;
  private nextAdaptiveStateSnapshotId = 1;
  private nextAdaptiveAuditEventId = 1;
  private nextVoiceUsageEventId = 1;
  private nextVoiceSystemEventId = 1;
  private nextPromptId = 1;
  private nextUserId = 1;
  private nextSessionId = 1;
  private skillAssessments: SkillAssessment[] = [];
  private nextSkillAssessmentId = 1;
  /** tokenHash -> { id, userId, expiresAt } */
  private passwordResets = new Map<
    string,
    { id: number; userId: number; expiresAt: Date }
  >();
  private nextPasswordResetId = 1;
  /** userId -> latest OTP row */
  private passwordResetOtpsByUser = new Map<
    number,
    { id: number; otpHash: string; expiresAt: Date; attempts: number }
  >();
  private nextPasswordResetOtpId = 1;

  async getChildProfile(id: number): Promise<ChildProfile | undefined> {
    return this.childProfiles.get(id);
  }

  async updateChildProfile(
    id: number,
    updates: UpdateChildProfileRequest,
  ): Promise<ChildProfile | undefined> {
    const existing = this.childProfiles.get(id);
    if (!existing) {
      return undefined;
    }

    const updated: ChildProfile = {
      ...existing,
      ...updates,
      sensoryPreferences:
        updates.sensoryPreferences ?? existing.sensoryPreferences ?? null,
      communicationBoard: (updates.communicationBoard !== undefined
        ? updates.communicationBoard
        : (existing.communicationBoard ?? { icons: {} })) as CommunicationBoardSettings,
    };

    this.childProfiles.set(id, updated);
    return updated;
  }

  async createChildProfile(profile: InsertChildProfile): Promise<ChildProfile> {
    const newProfile: ChildProfile = {
      id: this.nextChildProfileId++,
      userId: profile.userId ?? null,
      name: profile.name,
      avatar: profile.avatar ?? "default-avatar.png",
      theme: profile.theme ?? "calm",
      complexityLevel: profile.complexityLevel ?? 1,
      interfaceType: profile.interfaceType ?? "hybrid",
      sensoryPreferences:
        profile.sensoryPreferences ?? {
          sound: true,
          vibration: true,
          visualFeedback: true,
        },
      communicationBoard: (profile.communicationBoard ?? { icons: {} }) as CommunicationBoardSettings,
    };
    this.childProfiles.set(newProfile.id, newProfile);
    return newProfile;
  }

  async getChildProfilesByUserId(userId: number): Promise<ChildProfile[]> {
    return Array.from(this.childProfiles.values()).filter((c) => c.userId === userId);
  }

  async createUser(user: InsertUser): Promise<User> {
    const newUser: User = {
      id: this.nextUserId++,
      email: user.email.toLowerCase(),
      passwordHash: user.passwordHash,
      name: user.name ?? "Caregiver",
      createdAt: new Date(),
    };
    this.users.set(newUser.id, newUser);
    return newUser;
  }

  async createUserWithChildAndSession(args: {
    user: InsertUser;
    childProfile: Omit<InsertChildProfile, "userId">;
    session: InsertSession;
  }): Promise<{ user: User; childProfile: ChildProfile; session: Session }> {
    const user = await this.createUser(args.user);
    const childProfile = await this.createChildProfile({ ...args.childProfile, userId: user.id });
    const session = await this.createSession({ ...args.session, userId: user.id });
    return { user, childProfile, session };
  }

  async updateUser(id: number, updates: { name?: string; passwordHash?: string }): Promise<User | undefined> {
    const u = this.users.get(id);
    if (!u) return undefined;
    const updated = { ...u, ...updates };
    this.users.set(id, updated);
    return updated;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find((u) => u.email === email.toLowerCase());
  }

  async getUserById(id: number): Promise<User | undefined> {
    return this.users.get(id);
  }

  async createSession(session: InsertSession): Promise<Session> {
    const user = this.users.get(session.userId);
    if (!user) throw new Error("User not found");
    const newSession: Session = {
      id: this.nextSessionId++,
      userId: session.userId,
      token: hashToken(session.token),
      expiresAt: new Date(session.expiresAt),
      createdAt: new Date(),
    };
    this.sessions.set(newSession.token, { ...newSession, user });
    return newSession;
  }

  async getSessionByToken(token: string): Promise<(Session & { user: User }) | undefined> {
    const s = this.sessions.get(hashToken(token));
    if (!s || new Date(s.expiresAt) < new Date()) return undefined;
    return s;
  }

  async deleteSession(token: string): Promise<void> {
    this.sessions.delete(hashToken(token));
  }

  async deleteSessionsForUser(userId: number): Promise<void> {
    for (const [key, sess] of Array.from(this.sessions.entries())) {
      if (sess.userId === userId) this.sessions.delete(key);
    }
  }

  async deleteExpiredSessions(now?: Date): Promise<number> {
    const cutoff = now ?? new Date();
    let removed = 0;
    for (const [token, sess] of Array.from(this.sessions.entries())) {
      if (new Date(sess.expiresAt) < cutoff) {
        this.sessions.delete(token);
        removed += 1;
      }
    }
    return removed;
  }

  async getFirstUser(): Promise<User | undefined> {
    return Array.from(this.users.values())[0];
  }

  async deletePasswordResetTokensForUser(userId: number): Promise<void> {
    for (const [hash, row] of Array.from(this.passwordResets.entries())) {
      if (row.userId === userId) this.passwordResets.delete(hash);
    }
  }

  async createPasswordResetToken(args: {
    userId: number;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }> {
    const id = this.nextPasswordResetId++;
    this.passwordResets.set(args.tokenHash, {
      id,
      userId: args.userId,
      expiresAt: new Date(args.expiresAt),
    });
    return { id };
  }

  async getPasswordResetByTokenHash(
    tokenHash: string,
  ): Promise<{ id: number; userId: number; expiresAt: Date } | undefined> {
    return this.passwordResets.get(tokenHash);
  }

  async deletePasswordResetToken(id: number): Promise<void> {
    for (const [hash, row] of Array.from(this.passwordResets.entries())) {
      if (row.id === id) {
        this.passwordResets.delete(hash);
        return;
      }
    }
  }

  async deletePasswordResetOtpsForUser(userId: number): Promise<void> {
    this.passwordResetOtpsByUser.delete(userId);
  }

  async createPasswordResetOtp(args: {
    userId: number;
    otpHash: string;
    expiresAt: Date;
  }): Promise<{ id: number }> {
    const id = this.nextPasswordResetOtpId++;
    this.passwordResetOtpsByUser.set(args.userId, {
      id,
      otpHash: args.otpHash,
      expiresAt: new Date(args.expiresAt),
      attempts: 0,
    });
    return { id };
  }

  async getPasswordResetOtpForUser(
    userId: number,
  ): Promise<{ id: number; otpHash: string; expiresAt: Date; attempts: number } | undefined> {
    return this.passwordResetOtpsByUser.get(userId);
  }

  async incrementPasswordResetOtpAttempts(id: number): Promise<void> {
    for (const [uid, row] of Array.from(this.passwordResetOtpsByUser.entries())) {
      if (row.id === id) {
        this.passwordResetOtpsByUser.set(uid, { ...row, attempts: row.attempts + 1 });
        return;
      }
    }
  }

  async createSessionLog(log: InsertSessionLog): Promise<SessionLog> {
    const newLog: SessionLog = {
      id: this.nextSessionLogId++,
      childId: log.childId,
      eventType: log.eventType,
      details: log.details,
      isCorrect: log.isCorrect ?? null,
      responseTimeMs: log.responseTimeMs ?? null,
      createdAt: new Date(),
    };

    this.sessionLogs.unshift(newLog);
    return newLog;
  }

  async getSessionLogs(
    childId: number,
    limitOrOptions?: number | { limit?: number; offset?: number },
    offsetArg?: number,
  ): Promise<SessionLog[]> {
    const options =
      typeof limitOrOptions === "number"
        ? { limit: limitOrOptions, offset: offsetArg ?? 0 }
        : limitOrOptions;
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const list = this.sessionLogs.filter((log) => log.childId === childId);
    return list.slice(offset, offset + limit);
  }

  async createVoiceUsageEvent(event: InsertVoiceUsageEvent): Promise<VoiceUsageEvent> {
    const row: VoiceUsageEvent = {
      id: this.nextVoiceUsageEventId++,
      childId: event.childId,
      privacyClass: event.privacyClass ?? "behavioral",
      eventType: event.eventType,
      provider: event.provider ?? "unknown",
      uiActionId: event.uiActionId ?? null,
      latencyMs: event.latencyMs ?? null,
      failureCode: event.failureCode ?? null,
      createdAt: new Date(),
    };
    this.voiceUsageEvents.unshift(row);
    return row;
  }

  async listVoiceUsageEvents(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<VoiceUsageEvent[]> {
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const list = this.voiceUsageEvents.filter((event) => event.childId === childId);
    return list.slice(offset, offset + limit);
  }

  async getVoiceUsageSummary(childId: number, sampleEnrolled: boolean): Promise<VoiceUsageSummary> {
    const list = this.voiceUsageEvents.filter((event) => event.childId === childId);
    return summarizeVoiceUsageEvents(list, sampleEnrolled);
  }

  async createVoiceSystemEvent(event: InsertVoiceSystemEvent): Promise<VoiceSystemEvent> {
    const row: VoiceSystemEvent = {
      id: this.nextVoiceSystemEventId++,
      privacyClass: event.privacyClass ?? "system",
      component: event.component,
      eventType: event.eventType,
      provider: event.provider ?? "unknown",
      latencyMs: event.latencyMs ?? null,
      statusCode: event.statusCode ?? null,
      failureCode: event.failureCode ?? null,
      createdAt: new Date(),
    };
    this.voiceSystemEvents.unshift(row);
    return row;
  }

  async getVoiceSystemSummary(): Promise<VoiceSystemSummary> {
    return summarizeVoiceSystemEvents(this.voiceSystemEvents);
  }

  async createAdaptiveStateSnapshot(
    row: InsertAdaptiveStateSnapshotRow,
  ): Promise<AdaptiveStateSnapshotRow> {
    const created: AdaptiveStateSnapshotRow = {
      id: this.nextAdaptiveStateSnapshotId++,
      childId: row.childId,
      schemaVersion: row.schemaVersion,
      sequenceNumber: row.sequenceNumber,
      snapshot: row.snapshot,
      createdAt: new Date(),
    };
    this.adaptiveStateSnapshots.unshift(created.snapshot);
    return created;
  }

  async getLatestAdaptiveStateSnapshot(childId: number): Promise<AdaptiveStateSnapshot | undefined> {
    return this.adaptiveStateSnapshots.find((snapshot) => snapshot.childId === childId);
  }

  async listAdaptiveStateSnapshots(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<AdaptiveStateSnapshot[]> {
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const list = this.adaptiveStateSnapshots.filter((snapshot) => snapshot.childId === childId);
    return list.slice(offset, offset + limit);
  }

  async createAdaptiveAuditEvent(
    row: InsertAdaptiveAuditEventRow,
  ): Promise<AdaptiveAuditEventRow> {
    const created: AdaptiveAuditEventRow = {
      id: this.nextAdaptiveAuditEventId++,
      childId: row.childId,
      schemaVersion: row.schemaVersion,
      sequenceNumber: row.sequenceNumber,
      eventId: row.eventId,
      eventType: row.eventType,
      audit: row.audit,
      createdAt: new Date(),
    };
    this.adaptiveAuditEvents.unshift(created.audit);
    return created;
  }

  async listAdaptiveAuditEvents(
    childId: number,
    options?: { limit?: number; offset?: number },
  ): Promise<AdaptiveAuditEntry[]> {
    const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
    const offset = Math.max(0, options?.offset ?? 0);
    const list = this.adaptiveAuditEvents.filter((audit) => audit.childId === childId);
    return list.slice(offset, offset + limit);
  }

  async getPrompts(): Promise<Prompt[]> {
    return [...this.prompts].sort((a, b) => a.id - b.id);
  }

  async createPrompt(prompt: InsertPrompt): Promise<Prompt> {
    const normalizedOptions = Array.from(
      prompt.options as ArrayLike<unknown>,
      (option) => String(option),
    );
    const newPrompt: Prompt = {
      id: this.nextPromptId++,
      skillCategory: prompt.skillCategory,
      promptText: prompt.promptText,
      options: normalizedOptions,
      expectedResponse: prompt.expectedResponse,
      complexityLevel: prompt.complexityLevel ?? 1,
      isActive: prompt.isActive ?? true,
    };

    this.prompts.push(newPrompt);
    return newPrompt;
  }

  async getLatestSkillAssessment(childId: number): Promise<SkillAssessment | undefined> {
    const list = this.skillAssessments
      .filter((a) => a.childId === childId)
      .sort(
        (a, b) =>
          new Date(b.completedAt ?? 0).getTime() - new Date(a.completedAt ?? 0).getTime(),
      );
    return list[0];
  }

  async createSkillAssessment(assessment: InsertSkillAssessment): Promise<SkillAssessment> {
    const newAssessment: SkillAssessment = {
      id: this.nextSkillAssessmentId++,
      childId: assessment.childId,
      domainScores: assessment.domainScores as AssessmentDomainScores,
      supportLevel: assessment.supportLevel,
      recommendedComplexity: assessment.recommendedComplexity ?? 1,
      freeResponseData: assessment.freeResponseData ?? null,
      aiSummary: assessment.aiSummary ?? null,
      completedAt: new Date(),
    };
    this.skillAssessments.push(newAssessment);
    return newAssessment;
  }
}

export function createStorage(): IStorage {
  if (process.env.NODE_ENV === "test") return new MemoryStorage();
  return isDatabaseConfigured ? new DatabaseStorage() : new MemoryStorage();
}

export let storage: IStorage = createStorage();

export function resetStorageForTests() {
  if (process.env.NODE_ENV !== "test") return;
  storage = new MemoryStorage();
}