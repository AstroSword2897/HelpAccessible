import type {
  InsertChildProfile,
  InsertSessionLog,
  InsertAdaptiveAuditEventRow,
  InsertAdaptiveStateSnapshotRow,
  InsertVoiceSystemEvent,
  InsertVoiceUsageEvent,
  InsertEmailDelivery,
  InsertEmailDeliveryEvent,
  InsertEmailInboxMessage,
  InsertMailAttachment,
  InsertMailMessage,
  InsertMailProviderConnection,
  InsertMailSyncCursor,
  InsertMailbox,
  InsertPrompt,
  InsertSkillAssessment,
  InsertUser,
  InsertSession,
  ChildProfile,
  SessionLog,
  VoiceSystemEvent,
  VoiceUsageEvent,
  EmailDelivery,
  EmailDeliveryEvent,
  EmailInboxMessage,
  MailAttachment,
  MailMessage,
  MailProviderConnection,
  MailSyncCursor,
  Mailbox,
  Prompt,
  SkillAssessment,
  CarePlanItem,
  InsertCarePlanItem,
  InterventionCompletion,
  InsertOutcomeSnapshot,
  OutcomeSnapshot,
  TabletEvent,
  InsertTabletEvent,
  BehaviorEvent,
  InsertBehaviorEvent,
  InsertCrisisEvent,
  InsertCrisisSignalSnapshot,
  CrisisEvent,
  CrisisSignalSnapshot,
  CrisisTriggerType,
  CrisisSuppressionRule,
  TherapistInvite,
  TherapistChildLink,
  User,
  Session,
  UpdateChildProfileRequest,
  OutboxEvent,
  InsertOutboxEvent,
  LearnerProfileRow,
  InsertLearnerProfile,
  SkillTargetRow,
  SkillSessionLogRow,
} from "@shared/schema";
import { normalizeTagsForStorage } from "@shared/behavior/normalize";
import type { CarePlanPatchItem } from "@shared/behavior/carePlanPatch";
import { hashToken } from "../../security/token";
import type { AdaptiveAuditEntry, AdaptiveStateSnapshot } from "@shared/adaptive/snapshots";
import {
  buildBehaviorCreatedOutbox,
  buildCommunicationTapOutbox,
  buildCrisisFiredOutbox,
} from "../../events/outboxEnvelopes";
import type { IStorage } from "../types";
import { outboxClaimLeaseMs, summarizeVoiceUsageEvents, summarizeVoiceSystemEvents } from "../helpers";
import type { MemoryStorage } from "../MemoryStorage";

// Domain: auth (MemoryStorage)
export async function createUser(store: MemoryStorage, user: InsertUser): Promise<User> {
  const newUser: User = {
    id: store.nextUserId++,
    email: user.email.toLowerCase(),
    passwordHash: user.passwordHash,
    name: user.name ?? "Caregiver",
    role: (user as InsertUser & { role?: User["role"] }).role ?? "caregiver",
    displayTitle: (user as InsertUser & { displayTitle?: string | null }).displayTitle ?? null,
    organization: (user as InsertUser & { organization?: string | null }).organization ?? null,
    createdAt: new Date(),
  };
  store.users.set(newUser.id, newUser);
  return newUser;
}

export async function createUserWithChildAndSession(store: MemoryStorage, args: {
  user: InsertUser;
  childProfile: Omit<InsertChildProfile, "userId">;
  session: InsertSession;
}): Promise<{ user: User; childProfile: ChildProfile; session: Session }> {
  const user = await store.createUser(args.user);
  const childProfile = await store.createChildProfile({ ...args.childProfile, userId: user.id });
  const session = await store.createSession({ ...args.session, userId: user.id });
  return { user, childProfile, session };
}

export async function updateUser(store: MemoryStorage, 
  id: number,
  updates: { name?: string; passwordHash?: string; displayTitle?: string | null; organization?: string | null },
): Promise<User | undefined> {
  const u = store.users.get(id);
  if (!u) return undefined;
  const updated = { ...u, ...updates };
  store.users.set(id, updated);
  return updated;
}

export async function getUserByEmail(store: MemoryStorage, email: string): Promise<User | undefined> {
  return Array.from(store.users.values()).find((u) => u.email === email.toLowerCase());
}

export async function getUserById(store: MemoryStorage, id: number): Promise<User | undefined> {
  return store.users.get(id);
}

export async function createSession(store: MemoryStorage, session: InsertSession): Promise<Session> {
  const user = store.users.get(session.userId);
  if (!user) throw new Error("User not found");
  const newSession: Session = {
    id: store.nextSessionId++,
    userId: session.userId,
    token: hashToken(session.token),
    expiresAt: new Date(session.expiresAt),
    createdAt: new Date(),
  };
  store.sessions.set(newSession.token, { ...newSession, user });
  return newSession;
}

export async function getSessionByToken(store: MemoryStorage, token: string): Promise<(Session & { user: User }) | undefined> {
  const s = store.sessions.get(hashToken(token));
  if (!s || new Date(s.expiresAt) < new Date()) return undefined;
  return s;
}

export async function deleteSession(store: MemoryStorage, token: string): Promise<void> {
  store.sessions.delete(hashToken(token));
}

export async function deleteSessionsForUser(store: MemoryStorage, userId: number): Promise<void> {
  for (const [key, sess] of Array.from(store.sessions.entries())) {
    if (sess.userId === userId) store.sessions.delete(key);
  }
}

export async function deleteExpiredSessions(store: MemoryStorage, now?: Date): Promise<number> {
  const cutoff = now ?? new Date();
  let removed = 0;
  for (const [token, sess] of Array.from(store.sessions.entries())) {
    if (new Date(sess.expiresAt) < cutoff) {
      store.sessions.delete(token);
      removed += 1;
    }
  }
  return removed;
}

export async function getFirstUser(store: MemoryStorage): Promise<User | undefined> {
  return Array.from(store.users.values())[0];
}

export async function deletePasswordResetTokensForUser(store: MemoryStorage, userId: number): Promise<void> {
  for (const [hash, row] of Array.from(store.passwordResets.entries())) {
    if (row.userId === userId) store.passwordResets.delete(hash);
  }
}

export async function createPasswordResetToken(store: MemoryStorage, args: {
  userId: number;
  tokenHash: string;
  expiresAt: Date;
}): Promise<{ id: number }> {
  const id = store.nextPasswordResetId++;
  store.passwordResets.set(args.tokenHash, {
    id,
    userId: args.userId,
    expiresAt: new Date(args.expiresAt),
  });
  return { id };
}

export async function getPasswordResetByTokenHash(store: MemoryStorage, 
  tokenHash: string,
): Promise<{ id: number; userId: number; expiresAt: Date } | undefined> {
  return store.passwordResets.get(tokenHash);
}

export async function deletePasswordResetToken(store: MemoryStorage, id: number): Promise<void> {
  for (const [hash, row] of Array.from(store.passwordResets.entries())) {
    if (row.id === id) {
      store.passwordResets.delete(hash);
      return;
    }
  }
}

export async function deletePasswordResetOtpsForUser(store: MemoryStorage, userId: number): Promise<void> {
  store.passwordResetOtpsByUser.delete(userId);
}

export async function createPasswordResetOtp(store: MemoryStorage, args: {
  userId: number;
  otpHash: string;
  expiresAt: Date;
}): Promise<{ id: number }> {
  const id = store.nextPasswordResetOtpId++;
  store.passwordResetOtpsByUser.set(args.userId, {
    id,
    otpHash: args.otpHash,
    expiresAt: new Date(args.expiresAt),
    attempts: 0,
  });
  return { id };
}

export async function getPasswordResetOtpForUser(store: MemoryStorage, 
  userId: number,
): Promise<{ id: number; otpHash: string; expiresAt: Date; attempts: number } | undefined> {
  return store.passwordResetOtpsByUser.get(userId);
}

export async function incrementPasswordResetOtpAttempts(store: MemoryStorage, id: number): Promise<void> {
  for (const [uid, row] of Array.from(store.passwordResetOtpsByUser.entries())) {
    if (row.id === id) {
      // Mutate in place so concurrent awaits see a single counter (no lost updates from stale copies).
      row.attempts += 1;
      store.passwordResetOtpsByUser.set(uid, row);
      return;
    }
  }
}

