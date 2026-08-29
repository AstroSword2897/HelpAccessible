import type Redis from "ioredis";
import { hashToken } from "../security/token";
import { logger } from "../log";
import { SessionStoreUnavailableError, normalizeRole, type VerifiedSession } from "./types";

const REDIS_PREFIX = process.env.REDIS_PREFIX?.trim() || "auxel";

type StoredSessionRecord = {
  user: { id: number; email: string; name: string; role?: "caregiver" | "therapist" };
  expiresAt: string;
  createdAt: string;
};

export function redisSessionKey(rawToken: string): string {
  return `${REDIS_PREFIX}:session:${hashToken(rawToken)}`;
}

function parseSessionRecord(raw: string | null): VerifiedSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredSessionRecord;
    const expiresAt = new Date(parsed.expiresAt);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) {
      return null;
    }
    if (!parsed.user?.id || !parsed.user?.email) return null;
    return {
      userId: parsed.user.id,
      email: parsed.user.email,
      role: normalizeRole(parsed.user.role),
    };
  } catch (err) {
    logger.debug(
      { err: err instanceof Error ? err.message : String(err) },
      "session-verify: ignoring corrupt Redis session payload",
    );
    return null;
  }
}

export async function verifyRedisSession(redis: Redis, token: string): Promise<VerifiedSession | null> {
  let raw: string | null;
  try {
    raw = await redis.get(redisSessionKey(token));
  } catch (err) {
    throw new SessionStoreUnavailableError(
      err instanceof Error ? err.message : "Redis session lookup failed",
    );
  }
  const session = parseSessionRecord(raw);
  if (!session) {
    try {
      await redis.del(redisSessionKey(token));
    } catch {
      // Best-effort cleanup; missing/expired tokens still 401.
    }
    return null;
  }
  return session;
}
