import type Redis from "ioredis";
import { pool, isDatabaseConfigured } from "../db";
import { getRedis } from "../redis";
import { SessionStoreUnavailableError, type SessionLookup } from "./types";
import { verifyRedisSession } from "./verifyRedis";
import { verifyAuthSchemaSession } from "./verifyAuthSchema";

export function createSessionLookup(overrides?: {
  redis?: Redis | null;
  useRedis?: boolean;
}): SessionLookup {
  return async (token) => {
    const useRedis = overrides?.useRedis ?? Boolean(process.env.REDIS_URL?.trim());
    if (useRedis) {
      const redis = overrides?.redis === undefined ? getRedis() : overrides.redis;
      if (!redis) {
        throw new SessionStoreUnavailableError("REDIS_URL is set but Redis client is unavailable");
      }
      return verifyRedisSession(redis, token);
    }
    if (!isDatabaseConfigured || !pool) {
      throw new SessionStoreUnavailableError("DATABASE_URL is required when Redis is not configured");
    }
    return verifyAuthSchemaSession(pool, token);
  };
}
