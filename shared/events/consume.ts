/**
 * Server-only: consume AuXel domain events from Redis Streams (consumer groups).
 * Do not import from the Vite client bundle.
 *
 * New groups use startId `$` (tip of stream) — no replay of existing entries.
 * Redis Streams are a forward bus, not a historical event store.
 */
import type Redis from "ioredis";
import { ZodError } from "zod";
import { eventsStreamKey } from "./keys";
import { safeParseAuxelEvent, type AuxelEvent } from "./schemas";

export type EnsureConsumerGroupOpts = {
  group: string;
  prefix?: string;
  /** Default `$` — only new messages after group creation. */
  startId?: string;
};

export async function ensureConsumerGroup(
  redis: Redis,
  opts: EnsureConsumerGroupOpts,
): Promise<void> {
  const key = eventsStreamKey(opts.prefix);
  const startId = opts.startId ?? "$";
  try {
    await redis.xgroup("CREATE", key, opts.group, startId, "MKSTREAM");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("BUSYGROUP")) return;
    throw err;
  }
}

export type ReadGroupOpts = {
  group: string;
  consumer: string;
  count?: number;
  blockMs?: number;
  prefix?: string;
};

export type ReadGroupMessage = {
  streamId: string;
  event: AuxelEvent;
};

type StreamRaw = [string, [string, string[]][]];

/**
 * XREADGROUP … STREAMS key >
 * Invalid JSON / schema failures: warn + XACK (avoid unbounded PEL growth).
 */
export async function readGroup(
  redis: Redis,
  opts: ReadGroupOpts,
): Promise<ReadGroupMessage[]> {
  const key = eventsStreamKey(opts.prefix);
  const count = opts.count ?? 10;
  const blockMs = opts.blockMs ?? 2000;

  const raw = (await redis.xreadgroup(
    "GROUP",
    opts.group,
    opts.consumer,
    "COUNT",
    count,
    "BLOCK",
    blockMs,
    "STREAMS",
    key,
    ">",
  )) as StreamRaw[] | null;

  if (!raw || raw.length === 0) return [];

  const out: ReadGroupMessage[] = [];
  const poisonIds: string[] = [];

  for (const [, entries] of raw) {
    for (const [streamId, fields] of entries) {
      const fieldMap: Record<string, string> = {};
      for (let i = 0; i < fields.length; i += 2) {
        fieldMap[fields[i]] = fields[i + 1];
      }
      const json = fieldMap.json;
      if (!json) {
        console.warn("[events] stream entry missing json field", { streamId });
        poisonIds.push(streamId);
        continue;
      }
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(json);
      } catch {
        console.warn("[events] invalid json in stream entry", { streamId });
        poisonIds.push(streamId);
        continue;
      }
      const parsed = safeParseAuxelEvent(parsedJson);
      if (!parsed.success) {
        const issues =
          parsed.error instanceof ZodError
            ? parsed.error.issues.slice(0, 3)
            : [{ message: parsed.error.message }];
        console.warn("[events] envelope schema failed; acking poison", {
          streamId,
          issues,
        });
        poisonIds.push(streamId);
        continue;
      }
      out.push({ streamId, event: parsed.data });
    }
  }

  if (poisonIds.length > 0) {
    await ack(redis, { group: opts.group, streamIds: poisonIds, prefix: opts.prefix });
  }

  return out;
}

export async function ack(
  redis: Redis,
  opts: { group: string; streamIds: string[]; prefix?: string },
): Promise<number> {
  if (opts.streamIds.length === 0) return 0;
  const key = eventsStreamKey(opts.prefix);
  return redis.xack(key, opts.group, ...opts.streamIds);
}
