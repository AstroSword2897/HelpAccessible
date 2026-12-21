/**
 * Batch write queue for session logs.
 * Instead of one INSERT per request (expensive), we buffer logs
 * and flush them in a single batch every second.
 * Under 1 000 requests/s this reduces DB round-trips by 1 000×.
 */
import type { InsertSessionLog, SessionLog } from "@shared/schema";
import { logger } from "../log";

type FlushFn = (batch: InsertSessionLog[]) => Promise<SessionLog[]>;

let buffer: InsertSessionLog[] = [];
let flushTimer: ReturnType<typeof setInterval> | null = null;
let flushFn: FlushFn | null = null;

export function startLogBatcher(flush: FlushFn, intervalMs = 1000): void {
  flushFn = flush;
  if (flushTimer) clearInterval(flushTimer);
  flushTimer = setInterval(async () => {
    if (buffer.length === 0 || !flushFn) return;
    const batch = buffer.splice(0, buffer.length);
    try {
      await flushFn(batch);
    } catch (err) {
      logger.error({ err }, "[logBatcher] flush error");
      // Re-queue on failure (best-effort)
      buffer.unshift(...batch);
    }
  }, intervalMs);
  flushTimer.unref?.();
}

export function stopLogBatcher(): void {
  if (flushTimer) clearInterval(flushTimer);
  flushTimer = null;
}

export function enqueueLog(log: InsertSessionLog): void {
  buffer.push(log);
}

/** Flush remaining logs synchronously (call on process exit). */
export async function drainLogs(): Promise<void> {
  if (!flushFn || buffer.length === 0) return;
  const batch = buffer.splice(0, buffer.length);
  await flushFn(batch);
}
