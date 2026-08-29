import Redis from "ioredis";

let redis: Redis | null = null;

export function getRedis(): Redis | null {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;
  if (!redis) {
    redis = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
    redis.connect().catch(() => {
      // /ready and verify map connection failures to 503/500; do not crash boot.
    });
  }
  return redis;
}

export async function pingRedis(): Promise<boolean> {
  const client = getRedis();
  if (!client) return false;
  try {
    const pong = await client.ping();
    return pong === "PONG" || pong === "pong";
  } catch {
    return false;
  }
}
