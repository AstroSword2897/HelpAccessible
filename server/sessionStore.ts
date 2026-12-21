import { randomBytes } from "crypto";
import Redis from "ioredis";
import { storage } from "./storage";
import { hashToken } from "./security/token";
import { logger } from "./log";

const SESSION_DAYS = 30;
const DEFAULT_COOKIE_NAME = "auxel_session";
const REDIS_PREFIX = process.env.REDIS_PREFIX?.trim() || "auxel";

export type SessionUserSnapshot = {
  id: number;
  email: string;
  name: string;
  role?: "caregiver" | "therapist";
};

type StoredSessionRecord = {
  user: SessionUserSnapshot;
  expiresAt: string;
  createdAt: string;
};

export type RuntimeSession = {
  token: string;
  user: SessionUserSnapshot;
  expiresAt: Date;
};

export interface RuntimeSessionStore {
  cookieName: string;
  defaultMaxAgeMs: number;
  createSession(user: SessionUserSnapshot, expiresAt?: Date): Promise<RuntimeSession>;
  getSession(token: string): Promise<RuntimeSession | null>;
  deleteSession(token: string): Promise<void>;
  deleteSessionsForUser(userId: number): Promise<void>;
  updateSessionUser(token: string, user: SessionUserSnapshot): Promise<void>;
  deleteExpiredSessions(now?: Date): Promise<number>;
}

/** Redis key uses SHA-256(token) so a dump cannot yield live cookie values. */
function sessionKey(rawToken: string): string {
  return `${REDIS_PREFIX}:session:${hashToken(rawToken)}`;
}

function userSessionKey(userId: number): string {
  return `${REDIS_PREFIX}:user-sessions:${userId}`;
}

function toSessionRecord(user: SessionUserSnapshot, expiresAt: Date): StoredSessionRecord {
  return {
    user,
    expiresAt: expiresAt.toISOString(),
    createdAt: new Date().toISOString(),
  };
}

function parseSessionRecord(token: string, raw: string | null): RuntimeSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredSessionRecord;
    const expiresAt = new Date(parsed.expiresAt);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) {
      return null;
    }
    return {
      token,
      user: parsed.user,
      expiresAt,
    };
  } catch (err) {
    logger.debug(
      { err: err instanceof Error ? err.message : String(err) },
      "session-store: ignoring corrupt Redis session payload",
    );
    return null;
  }
}

class DatabaseBackedSessionStore implements RuntimeSessionStore {
  cookieName = DEFAULT_COOKIE_NAME;
  defaultMaxAgeMs = SESSION_DAYS * 24 * 60 * 60 * 1000;

  async createSession(user: SessionUserSnapshot, expiresAt = new Date(Date.now() + this.defaultMaxAgeMs)): Promise<RuntimeSession> {
    const token = randomBytes(32).toString("hex");
    await storage.createSession({ userId: user.id, token, expiresAt });
    return { token, user, expiresAt };
  }

  async getSession(token: string): Promise<RuntimeSession | null> {
    const row = await storage.getSessionByToken(token);
    if (!row) return null;
    return {
      token,
      user: { id: row.user.id, email: row.user.email, name: row.user.name },
      expiresAt: new Date(row.expiresAt),
    };
  }

  async deleteSession(token: string): Promise<void> {
    await storage.deleteSession(token);
  }

  async deleteSessionsForUser(userId: number): Promise<void> {
    await storage.deleteSessionsForUser(userId);
  }

  async updateSessionUser(_token: string, _user: SessionUserSnapshot): Promise<void> {
    // DB-backed sessions fetch the user fresh on each request.
  }

  async deleteExpiredSessions(now?: Date): Promise<number> {
    return storage.deleteExpiredSessions(now);
  }
}

class RedisBackedSessionStore implements RuntimeSessionStore {
  cookieName = DEFAULT_COOKIE_NAME;
  defaultMaxAgeMs = SESSION_DAYS * 24 * 60 * 60 * 1000;

  constructor(private readonly redis: Redis) {}

  async createSession(user: SessionUserSnapshot, expiresAt = new Date(Date.now() + this.defaultMaxAgeMs)): Promise<RuntimeSession> {
    const token = randomBytes(32).toString("hex");
    const tokenDigest = hashToken(token);
    const ttlSeconds = Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000));
    const record = JSON.stringify(toSessionRecord(user, expiresAt));
    await this.redis.set(sessionKey(token), record, "EX", ttlSeconds);
    await this.redis.sadd(userSessionKey(user.id), tokenDigest);
    await this.redis.expire(userSessionKey(user.id), ttlSeconds);
    return { token, user, expiresAt };
  }

  async getSession(token: string): Promise<RuntimeSession | null> {
    const raw = await this.redis.get(sessionKey(token));
    const session = parseSessionRecord(token, raw);
    if (!session) {
      await this.redis.del(sessionKey(token));
      return null;
    }
    return session;
  }

  async deleteSession(token: string): Promise<void> {
    const session = await this.getSession(token);
    await this.redis.del(sessionKey(token));
    if (session) {
      await this.redis.srem(userSessionKey(session.user.id), hashToken(token));
    }
  }

  async deleteSessionsForUser(userId: number): Promise<void> {
    const digests = await this.redis.smembers(userSessionKey(userId));
    if (digests.length > 0) {
      await this.redis.del(...digests.map((digest) => `${REDIS_PREFIX}:session:${digest}`));
    }
    await this.redis.del(userSessionKey(userId));
  }

  async updateSessionUser(token: string, user: SessionUserSnapshot): Promise<void> {
    const existing = await this.getSession(token);
    if (!existing) return;
    const ttlSeconds = Math.max(1, Math.ceil((existing.expiresAt.getTime() - Date.now()) / 1000));
    const tokenDigest = hashToken(token);
    await this.redis.set(
      sessionKey(token),
      JSON.stringify(toSessionRecord(user, existing.expiresAt)),
      "EX",
      ttlSeconds,
    );
    await this.redis.sadd(userSessionKey(user.id), tokenDigest);
    await this.redis.expire(userSessionKey(user.id), ttlSeconds);
  }

  async deleteExpiredSessions(): Promise<number> {
    // Redis handles expiry automatically.
    return 0;
  }
}

let runtimeStore: RuntimeSessionStore | null = null;

function createRuntimeStore(): RuntimeSessionStore {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (redisUrl) {
    const redis = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
    redis.connect().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      logger.error({ detail: message }, "[session-store] Redis connection failed, falling back to database sessions.");
    });
    return new RedisBackedSessionStore(redis);
  }
  return new DatabaseBackedSessionStore();
}

export function getRuntimeSessionStore(): RuntimeSessionStore {
  if (!runtimeStore) {
    runtimeStore = createRuntimeStore();
  }
  return runtimeStore;
}
