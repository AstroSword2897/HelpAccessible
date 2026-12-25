/**
 * TEST-1: under NODE_ENV=test every file's in-memory storage numbers users from 1, while sessions, rate limits and
 * the pipeline cache share one Redis. With the shared "auxel" prefix, a file revoking its user 1's sessions wiped
 * another file's live session. Each test file therefore gets its own prefix (a prefix already set is kept).
 */
import { randomBytes } from "node:crypto";

export function isolatedRedisPrefix(env: { REDIS_PREFIX?: string }): string {
  const set = env.REDIS_PREFIX?.trim();
  return set ? set : `auxel-test-${randomBytes(6).toString("hex")}`;
}
