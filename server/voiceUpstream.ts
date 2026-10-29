/**
 * VOICE-1: the limits on calls to the voice service, and the readers that enforce them
 * (docs/backlog/VOICE-1-proxy-hardening.md §2, §5). The values are proposed until measured in staging.
 * Nothing here knows about children, storage or voice telemetry.
 */
import { Readable } from "node:stream";
import { logger } from "./log";

export type VoiceLimits = {
  /** `/enrollments/handle` */
  handleMs: number;
  /** `/enroll` (several clips of model encoding) */
  enrollMs: number;
  /** `/synthesize`, including reading the answer */
  synthesizeMs: number;
  /** `/synthesize/stream`: until the headers arrive */
  streamHeadersMs: number;
  /** `/synthesize/stream`: longest wait for the next chunk while the client is reading */
  streamIdleMs: number;
  /** `/synthesize/stream`: the whole delivery after the headers */
  streamTotalMs: number;
  synthesisMaxBytes: number;
  /** Error bodies and small JSON answers */
  smallBodyMaxBytes: number;
};

export const VOICE_LIMITS: Readonly<VoiceLimits> = Object.freeze({
  handleMs: 5_000,
  enrollMs: 120_000,
  synthesizeMs: 30_000,
  streamHeadersMs: 10_000,
  streamIdleMs: 15_000,
  streamTotalMs: 120_000,
  synthesisMaxBytes: 10 * 1024 * 1024,
  smallBodyMaxBytes: 4 * 1024,
});

/** Error text passed on to the caller is cut to this many characters (as before VOICE-1). */
const ERROR_TEXT_MAX_CHARS = 500;

export function voiceLimits(overrides: Partial<VoiceLimits> = {}): VoiceLimits {
  return { ...VOICE_LIMITS, ...overrides };
}

/** True when a fetch or body read failed because its deadline passed. */
export function isDeadline(err: unknown): boolean {
  return err instanceof Error && err.name === "TimeoutError";
}

/** The abort reason for deadlines set with an AbortController, so isDeadline recognises them. */
export function deadlineReason(what: string): Error {
  const err = new Error(`${what} deadline passed`);
  err.name = "TimeoutError";
  return err;
}

export type UpstreamAttempt<T> = { ok: true; value: T } | { ok: false; timedOut: boolean; message: string };

/** Runs one exchange with the voice service; a throw becomes a result that says whether a deadline caused it. */
export async function attempt<T>(exchange: () => Promise<T>): Promise<UpstreamAttempt<T>> {
  try {
    return { ok: true, value: await exchange() };
  } catch (err) {
    return { ok: false, timedOut: isDeadline(err), message: err instanceof Error ? err.message : String(err) };
  }
}

export function isAudioContentType(contentType: string | null): contentType is string {
  return contentType != null && /^audio\//i.test(contentType.trim());
}

/**
 * Stops reading an answer we no longer want, so the voice service can stop sending it. The caller's decision
 * stands either way; a failure to cancel is logged, never thrown.
 */
export async function releaseBody(source: ReadableStreamDefaultReader<Uint8Array> | ReadableStream<Uint8Array> | null): Promise<void> {
  if (!source) return;
  try {
    await source.cancel();
  } catch (err) {
    logger.debug({ err, component: "voice_upstream" }, "cancelling an unwanted voice-service answer failed");
  }
}

/** Reads a body whole if it is at most `maxBytes`; otherwise cancels it and returns null. */
export async function readCapped(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<Buffer | null> {
  if (!body) return Buffer.alloc(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks, total);
    total += value.byteLength;
    if (total > maxBytes) {
      await releaseBody(reader);
      return null;
    }
    chunks.push(value);
  }
}

/**
 * Reads at most `maxBytes` of an error body and returns text fit to pass on. The status already says the call
 * failed, so a body that breaks off mid-read gives whatever arrived (the break is logged).
 */
export async function readErrorText(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
  } catch (err) {
    logger.debug({ err, component: "voice_upstream", status: res.status }, "voice-service error body broke off");
  }
  await releaseBody(reader);
  return Buffer.concat(chunks).subarray(0, maxBytes).toString("utf8").slice(0, ERROR_TEXT_MAX_CHARS);
}

/** Parses a small JSON answer; undefined when it is larger than `maxBytes`, empty or not JSON. */
export async function readJsonCapped(res: Response, maxBytes: number): Promise<unknown> {
  const buf = await readCapped(res.body, maxBytes);
  if (!buf || buf.length === 0) return undefined;
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch {
    return undefined; // Not JSON: the caller's schema check reports it as a bad answer.
  }
}

export type StreamEndReason = "idle_timeout" | "total_timeout" | "upstream_error";
export type StreamEnd =
  | { outcome: "completed"; bytes: number; durationMs: number }
  | { outcome: "failed"; reason: StreamEndReason; bytes: number; durationMs: number }
  | { outcome: "client_closed"; bytes: number; durationMs: number };

type StreamClocks = { waitingForData(): void; dataArrived(): void; stop(): void };

/**
 * The idle and overall clocks of one stream. The idle clock runs only between "waiting for data" and "data
 * arrived"; `onExpired` is called with whichever clock runs out.
 */
function streamClocks(
  limits: Pick<VoiceLimits, "streamIdleMs" | "streamTotalMs">,
  onExpired: (reason: "idle_timeout" | "total_timeout") => void,
): StreamClocks {
  let idleTimer: NodeJS.Timeout | undefined;
  const totalTimer = setTimeout(() => onExpired("total_timeout"), limits.streamTotalMs);
  return {
    waitingForData() {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => onExpired("idle_timeout"), limits.streamIdleMs);
    },
    dataArrived() {
      clearTimeout(idleTimer);
    },
    stop() {
      clearTimeout(idleTimer);
      clearTimeout(totalTimer);
    },
  };
}

/**
 * Wraps an upstream body in a Node stream that enforces the idle and overall limits and calls `onEnd` exactly
 * once with how the stream ended. The idle clock runs only while the client is waiting for data, so a slow
 * reader is not blamed on the voice service. Any ending other than completion cancels the upstream body.
 */
export function guardStream(
  body: ReadableStream<Uint8Array>,
  limits: Pick<VoiceLimits, "streamIdleMs" | "streamTotalMs">,
  onEnd: (end: StreamEnd) => void,
): Readable {
  return new GuardedVoiceStream(body, limits, onEnd);
}

/** The state of one guarded stream: bytes delivered so far, whether it has ended, and its clocks. */
class GuardedVoiceStream extends Readable {
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly clocks: StreamClocks;
  private readonly startedAt = Date.now();
  private deliveredBytes = 0;
  private endReported = false;

  constructor(
    body: ReadableStream<Uint8Array>,
    limits: Pick<VoiceLimits, "streamIdleMs" | "streamTotalMs">,
    private readonly onEnd: (end: StreamEnd) => void,
  ) {
    super();
    this.reader = body.getReader();
    this.clocks = streamClocks(limits, (reason) => this.fail(reason, deadlineReason(`voice stream ${reason}`)));
  }

  override _read(): void {
    this.clocks.waitingForData();
    this.reader.read().then(
      (chunk) => this.onChunk(chunk),
      (err: unknown) => this.fail("upstream_error", err instanceof Error ? err : new Error(String(err))),
    );
  }

  override _destroy(err: Error | null, callback: (error?: Error | null) => void): void {
    this.reportEnd({ outcome: "client_closed", ...this.progress() });
    // Not awaited: a stalled upstream must not hold up the client's close. releaseBody logs its own failure.
    void releaseBody(this.reader);
    callback(err);
  }

  private onChunk({ done, value }: ReadableStreamReadResult<Uint8Array>): void {
    if (this.endReported) return;
    this.clocks.dataArrived();
    if (done) {
      this.reportEnd({ outcome: "completed", ...this.progress() });
      this.push(null);
      return;
    }
    this.deliveredBytes += value.byteLength;
    this.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
  }

  private fail(reason: StreamEndReason, err: Error): void {
    if (this.endReported) return;
    this.reportEnd({ outcome: "failed", reason, ...this.progress() });
    this.destroy(err);
  }

  /** Reports the ending once; later endings (e.g. destroy after completion) are ignored. */
  private reportEnd(end: StreamEnd): void {
    if (this.endReported) return;
    this.endReported = true;
    this.clocks.stop();
    this.onEnd(end);
  }

  private progress(): { bytes: number; durationMs: number } {
    return { bytes: this.deliveredBytes, durationMs: Date.now() - this.startedAt };
  }
}
