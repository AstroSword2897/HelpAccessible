import type { Server } from "node:http";

export const DEFAULT_DRAIN_TIMEOUT_MS = 10_000;
const MAX_DRAIN_TIMEOUT_MS = 60_000;
/** The edge probes /ready every 10 s (deploy/caddy/Caddyfile): one interval plus margin. */
export const DEFAULT_NOT_READY_DELAY_MS = 11_000;
const MAX_NOT_READY_DELAY_MS = 60_000;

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

/** SHUTDOWN_NOT_READY_DELAY_MS, bounded to 0–60 s; anything unreadable uses the default. */
export function notReadyDelayFromEnv(raw: string | undefined): number {
  const n = Number(raw);
  if (raw == null || raw.trim() === "" || !Number.isFinite(n)) return DEFAULT_NOT_READY_DELAY_MS;
  return Math.max(0, Math.min(MAX_NOT_READY_DELAY_MS, Math.floor(n)));
}

/**
 * MI-4: an orderly stop. Stop the recurring jobs (so no new background work starts), stop
 * reporting not ready and keep serving for notReadyDelayMs (the load balancer needs a probe or two
 * to notice), stop accepting connections, let in-flight requests finish (bounded by drainTimeoutMs, then cut off),
 * then run the steps in order (each guarded, so one failure doesn't skip the rest). A job already
 * running when the signal arrives isn't awaited. Idempotent: a second signal waits on the first
 * shutdown instead of starting another.
 */
export function createGracefulShutdown(args: {
  server: Server;
  drainTimeoutMs: number;
  /** Called when shutdown starts: readiness should report draining from here on. */
  onDraining?: () => void;
  /** How long to keep serving after onDraining, before the server stops accepting. Default 0. */
  notReadyDelayMs?: number;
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
      args.onDraining?.();
      if ((args.notReadyDelayMs ?? 0) > 0) {
        args.log(`shutdown: not ready; serving for ${args.notReadyDelayMs} ms so the load balancer can move traffic`);
        await new Promise<void>((resolve) => setTimeout(resolve, args.notReadyDelayMs));
      }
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

/**
 * SIGTERM and SIGINT start the shutdown once. A later signal is logged and ignored; the handlers
 * stay installed, because Node's default action for a signal with no handler is to end the process,
 * which would cut the drain short. The drain is bounded, so the shutdown still finishes by itself.
 */
export function installShutdownSignals(args: {
  proc: Pick<NodeJS.Process, "on">;
  shutdown: () => Promise<void>;
  exit: (code: number) => void;
  log: (message: string) => void;
}): void {
  let started = false;
  const onSignal = (signal: string) => () => {
    if (started) {
      args.log(`shutdown: ${signal} received; shutdown already in progress`);
      return;
    }
    started = true;
    void args.shutdown().finally(() => args.exit(0));
  };
  args.proc.on("SIGTERM", onSignal("SIGTERM"));
  args.proc.on("SIGINT", onSignal("SIGINT"));
}
