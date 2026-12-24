import {
  childProfiles,
  users,
  sessions,
  passwordResetTokens,
  passwordResetOtps,
  type InsertChildProfile,
  type InsertUser,
  type InsertSession,
  type ChildProfile,
  type User,
  type Session,
  type CommunicationBoardSettings,
} from "@shared/schema";
import { DEFAULT_INSTRUCTIONAL_SUPPORT, type InstructionalSupport } from "@shared/instructional-safety/instructionalSupport";
import { normalizeScreenTimeSettings } from "@shared/parentalControls";
import { and, desc, eq, gt, lt, sql } from "drizzle-orm";
import { requireDatabase } from "../helpers";
import { hashToken } from "../../security/token";
import {
  authSessions,
  authUsers,
} from "@shared/authSchema";
import { shadowDelete, shadowInsert, shadowUpdate } from "./authDualWrite";

// Domain: auth (DatabaseStorage)
export async function createUser(user: InsertUser): Promise<User> {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    const [newUser] = await tx.insert(users).values(user).returning();
    await shadowInsert(tx, "users", authUsers, newUser as unknown as Record<string, unknown>);
    return newUser;
  });
}

export async function createUserWithChildAndSession(args: {
  user: InsertUser;
  childProfile: Omit<InsertChildProfile, "userId">;
  session: InsertSession;
}): Promise<{ user: User; childProfile: ChildProfile; session: Session }> {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    const [newUser] = await tx.insert(users).values(args.user).returning();
    await shadowInsert(tx, "users", authUsers, newUser as unknown as Record<string, unknown>);
    const [newChild] = await tx
      .insert(childProfiles)
      .values({
        ...args.childProfile,
        userId: newUser.id,
        communicationBoard: (args.childProfile.communicationBoard ?? { icons: {} }) as CommunicationBoardSettings,
        instructionalSupport: (args.childProfile.instructionalSupport ?? DEFAULT_INSTRUCTIONAL_SUPPORT) as InstructionalSupport,
        screenTimeSettings: normalizeScreenTimeSettings(args.childProfile.screenTimeSettings),
      })
      .returning();
    const [newSession] = await tx
      .insert(sessions)
      .values({ ...args.session, userId: newUser.id, token: hashToken(args.session.token) })
      .returning();
    await shadowInsert(tx, "sessions", authSessions, newSession as unknown as Record<string, unknown>);
    return { user: newUser, childProfile: newChild, session: newSession };
  });
}

export async function updateUser(
  id: number,
  updates: { name?: string; passwordHash?: string; displayTitle?: string | null; organization?: string | null },
): Promise<User | undefined> {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    const [updated] = await tx.update(users).set(updates).where(eq(users.id, id)).returning();
    if (updated) {
      await shadowUpdate(tx, "users", authUsers, updates as Record<string, unknown>, eq(authUsers.id, id));
    }
    return updated;
  });
}

export async function getUserByEmail(email: string): Promise<User | undefined> {
  const database = requireDatabase();
  const [u] = await database.select().from(users).where(eq(users.email, email.toLowerCase()));
  return u;
}

export async function getUserById(id: number): Promise<User | undefined> {
  const database = requireDatabase();
  const [u] = await database.select().from(users).where(eq(users.id, id));
  return u;
}

export async function createSession(session: InsertSession): Promise<Session> {
  const database = requireDatabase();
  return await database.transaction(async (tx) => {
    const [newSession] = await tx
      .insert(sessions)
      .values({ ...session, token: hashToken(session.token) })
      .returning();
    await shadowInsert(tx, "sessions", authSessions, newSession as unknown as Record<string, unknown>);
    return newSession;
  });
}

export async function getSessionByToken(token: string): Promise<(Session & { user: User }) | undefined> {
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

export async function deleteSession(token: string): Promise<void> {
  const database = requireDatabase();
  const hashed = hashToken(token);
  await database.transaction(async (tx) => {
    await tx.delete(sessions).where(eq(sessions.token, hashed));
    await shadowDelete(tx, "sessions", authSessions, eq(authSessions.token, hashed));
  });
}

export async function deleteSessionsForUser(userId: number): Promise<void> {
  const database = requireDatabase();
  await database.transaction(async (tx) => {
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await shadowDelete(tx, "sessions", authSessions, eq(authSessions.userId, userId));
  });
}

export async function deleteExpiredSessions(now?: Date): Promise<number> {
  const database = requireDatabase();
  const cutoff = now ?? new Date();
  return await database.transaction(async (tx) => {
    const result = await tx
      .delete(sessions)
      .where(lt(sessions.expiresAt, cutoff))
      .returning({ id: sessions.id });
    await shadowDelete(tx, "sessions", authSessions, lt(authSessions.expiresAt, cutoff));
    return result.length;
  });
}

export async function getFirstUser(): Promise<User | undefined> {
  const database = requireDatabase();
  const [u] = await database.select().from(users).limit(1);
  return u;
}

export async function deletePasswordResetTokensForUser(userId: number): Promise<void> {
  const database = requireDatabase();
  await database.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
}

export async function createPasswordResetToken(args: {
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

export async function getPasswordResetByTokenHash(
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

/**
 * F-22: one statement deletes an unexpired token and returns its user. Of two requests with the same token, only the
 * first gets a row back.
 */
export async function consumePasswordResetToken(
  tokenHash: string,
  now: Date,
): Promise<{ userId: number } | undefined> {
  const database = requireDatabase();
  const [row] = await database
    .delete(passwordResetTokens)
    .where(and(eq(passwordResetTokens.tokenHash, tokenHash), gt(passwordResetTokens.expiresAt, now)))
    .returning({ userId: passwordResetTokens.userId });
  return row;
}

export async function deletePasswordResetToken(id: number): Promise<void> {
  const database = requireDatabase();
  await database.delete(passwordResetTokens).where(eq(passwordResetTokens.id, id));
}

export async function deletePasswordResetOtpsForUser(userId: number): Promise<void> {
  const database = requireDatabase();
  await database.delete(passwordResetOtps).where(eq(passwordResetOtps.userId, userId));
}

export async function createPasswordResetOtp(args: {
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

export async function getPasswordResetOtpForUser(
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

/**
 * F-21: one statement takes an attempt only while fewer than `maxAttempts` were taken, so parallel guesses can't
 * all read the same count and all be compared.
 */
export async function claimPasswordResetOtpAttempt(id: number, maxAttempts: number): Promise<boolean> {
  const database = requireDatabase();
  const rows = await database
    .update(passwordResetOtps)
    .set({ attempts: sql`${passwordResetOtps.attempts} + 1` })
    .where(and(eq(passwordResetOtps.id, id), lt(passwordResetOtps.attempts, maxAttempts)))
    .returning({ id: passwordResetOtps.id });
  return rows.length === 1;
}

export async function incrementPasswordResetOtpAttempts(id: number): Promise<void> {
  const database = requireDatabase();
  // Atomic increment — avoid lost updates under concurrent verify attempts.
  await database
    .update(passwordResetOtps)
    .set({ attempts: sql`${passwordResetOtps.attempts} + 1` })
    .where(eq(passwordResetOtps.id, id));
}

