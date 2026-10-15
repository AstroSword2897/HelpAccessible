import type { Server } from "node:http";

export const DEFAULT_DRAIN_TIMEOUT_MS = 10_000;
const MAX_DRAIN_TIMEOUT_MS = 60_000;

export interface ShutdownStep {
  name: string;
  run: () => Promise<void>;
}

/** SHUTDOWN_DRAIN_TIMEOUT_MS, bounded to 0–60 s; anything unreadable uses the default. */
export function drainTimeoutFromEnv(raw: string | undefined): number {
  const n = Number(raw);
  if (raw == null || raw.trim() === "" || !Number.isFinite(n)) return DEFAULT_DRAIN_TIMEOUT_MS;
  return Math.max(0, Math.min(MAX_DRAIN_TIMEOUT_MS, Math.floor(n)));
}

/**
 * MI-4: an orderly stop. Stop the recurring jobs (so no new background work starts), stop
 * accepting connections, let in-flight requests finish (bounded by drainTimeoutMs, then cut off),
 * then run the steps in order (each guarded, so one failure doesn't skip the rest). A job already
 * running when the signal arrives isn't awaited. Idempotent: a second signal waits on the first
 * shutdown instead of starting another.
 */
export function createGracefulShutdown(args: {
  server: Server;
  drainTimeoutMs: number;
  /** Recurring jobs (setInterval handles), cleared before the drain. */
  intervals?: ReadonlyArray<ReturnType<typeof setInterval>>;
  steps: ShutdownStep[];
  log: (message: string) => void;
}): () => Promise<void> {
  let running: Promise<void> | null = null;

  async function drain(): Promise<void> {
    const closed = new Promise<void>((resolve) => args.server.close(() => resolve()));
    args.server.closeIdleConnections?.();
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), args.drainTimeoutMs);
    });
    const outcome = await Promise.race([closed.then(() => "drained" as const), timedOut]);
    clearTimeout(timer);
    if (outcome === "timeout") {
      args.log(`shutdown: requests still open after ${args.drainTimeoutMs} ms were forced closed`);
      args.server.closeAllConnections?.();
      await closed;
    } else {
      args.log("shutdown: in-flight requests drained");
    }
  }

  return () => {
    running ??= (async () => {
      for (const interval of args.intervals ?? []) clearInterval(interval);
      await drain();
      for (const step of args.steps) {
        try {
          await step.run();
        } catch (err) {
          args.log(`shutdown: ${step.name} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    })();
    return running;
  };
}
