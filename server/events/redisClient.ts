import Redis from "ioredis";

let relayRedis: Redis | null | undefined;

/** Dedicated Redis connection for the outbox relay (lazy). */
export function getOutboxRelayRedis(): Redis | null {
  if (relayRedis !== undefined) return relayRedis;
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    relayRedis = null;
    return null;
  }
  relayRedis = new Redis(url, {
    maxRetriesPerRequest: 2,
    lazyConnect: true,
    enableOfflineQueue: false,
  });
  return relayRedis;
}

export async function quitOutboxRelayRedis(): Promise<void> {
  if (!relayRedis) {
    relayRedis = undefined;
    return;
  }
  try {
    await relayRedis.quit();
  } catch {
    relayRedis.disconnect();
  }
  relayRedis = undefined;
}

/** Test helper: reset lazy singleton. */
export function resetOutboxRelayRedisForTests(): void {
  if (relayRedis) {
    try {
      relayRedis.disconnect();
    } catch {
      /* ignore */
    }
  }
  relayRedis = undefined;
}

/** Short PING for /ready. Does not reuse the outbox relay client. */
export async function pingRedis(url: string, timeoutMs = 1500): Promise<boolean> {
  const client = new Redis(url, {
    maxRetriesPerRequest: 1,
    connectTimeout: timeoutMs,
    commandTimeout: timeoutMs,
    lazyConnect: true,
    enableOfflineQueue: false,
  });
  try {
    await client.connect();
    const pong = await client.ping();
    return pong === "PONG";
  } catch {
    return false;
  } finally {
    try {
      client.disconnect();
    } catch {
      /* ignore */
    }
  }
}
