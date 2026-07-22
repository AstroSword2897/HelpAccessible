/** Redis key helpers for the AuXel events stream namespace. */

export const DEFAULT_REDIS_PREFIX = "auxel";

export function redisPrefix(explicit?: string): string {
  const fromEnv =
    typeof process !== "undefined" ? process.env.REDIS_PREFIX?.trim() : undefined;
  const raw = (explicit ?? fromEnv ?? DEFAULT_REDIS_PREFIX).trim();
  return raw.length > 0 ? raw : DEFAULT_REDIS_PREFIX;
}

/** Single multiplexed stream: `{prefix}:events` (e.g. `auxel:events`). */
export function eventsStreamKey(prefix?: string): string {
  return `${redisPrefix(prefix)}:events`;
}
