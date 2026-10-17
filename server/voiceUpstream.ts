/**
 * VOICE-1: the limits on calls to the voice service, and the readers that enforce them
 * (docs/backlog/VOICE-1-proxy-hardening.md §2, §5). The values are proposed until measured in staging.
 * Nothing here knows about children, storage or telemetry storage.
 */
import { Readable } from "node:stream";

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
  errorBodyMaxBytes: number;
};

export const VOICE_LIMITS: Readonly<VoiceLimits> = Object.freeze({
  handleMs: 5_000,
  enrollMs: 120_000,
  synthesizeMs: 30_000,
  streamHeadersMs: 10_000,
  streamIdleMs: 15_000,
  streamTotalMs: 120_000,
  synthesisMaxBytes: 10 * 1024 * 1024,
  errorBodyMaxBytes: 4 * 1024,
});

/** Error text passed on to the caller is cut to this many characters (as before VOICE-1). */
const ERROR_TEXT_MAX_CHARS = 500;

export function voiceLimits(overrides: Partial<VoiceLimits> = {}): VoiceLimits {
  return { ...VOICE_LIMITS, ...overrides };
}

/** True when a fetch or body read failed because its deadline passed (AbortSignal.timeout or deadlineAbort). */
export function isDeadline(err: unknown): boolean {
  return err instanceof Error && err.name === "TimeoutError";
}

/** The abort reason used for deadlines this module's callers set themselves, so isDeadline recognises them. */
export function deadlineReason(what: string): Error {
  const err = new Error(`${what} deadline passed`);
  err.name = "TimeoutError";
  return err;
}

export function isAudioContentType(contentType: string | null): boolean {
  return contentType != null && /^audio\//i.test(contentType.trim());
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
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
}

/** Reads at most `maxBytes` of an error body, releases the rest, and returns text fit to pass on. */
export async function readErrorText(res: Response, maxBytes = VOICE_LIMITS.errorBodyMaxBytes): Promise<string> {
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
  } catch {
    // An error body that fails mid-read still has whatever arrived; the status already says what happened.
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks).subarray(0, maxBytes).toString("utf8").slice(0, ERROR_TEXT_MAX_CHARS);
}

/** Parses a small JSON answer read up to `maxBytes`; undefined when it is larger, empty or not JSON. */
export async function readJsonCapped(res: Response, maxBytes = VOICE_LIMITS.errorBodyMaxBytes): Promise<unknown> {
  const buf = await readCapped(res.body, maxBytes);
  if (!buf || buf.length === 0) return undefined;
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch {
    return undefined;
  }
}

export type StreamEndReason = "idle_timeout" | "total_timeout" | "upstream_error";
export type StreamEnd =
  | { outcome: "completed"; bytes: number; durationMs: number }
  | { outcome: "failed"; reason: StreamEndReason; bytes: number; durationMs: number }
  | { outcome: "client_closed"; bytes: number; durationMs: number };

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
  const reader = body.getReader();
  const startedAt = Date.now();
  let bytes = 0;
  let settled = false;
  let idleTimer: NodeJS.Timeout | undefined;

  const settle = (end: StreamEnd): void => {
    if (settled) return;
    settled = true;
    clearTimeout(idleTimer);
    clearTimeout(totalTimer);
    onEnd(end);
  };
  const fail = (reason: StreamEndReason, err: Error): void => {
    if (settled) return;
    settle({ outcome: "failed", reason, bytes, durationMs: Date.now() - startedAt });
    stream.destroy(err);
  };
  const totalTimer = setTimeout(() => fail("total_timeout", deadlineReason("voice stream total")), limits.streamTotalMs);

  const stream = new Readable({
    read() {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => fail("idle_timeout", deadlineReason("voice stream idle")), limits.streamIdleMs);
      reader.read().then(
        ({ done, value }) => {
          if (settled) return;
          clearTimeout(idleTimer);
          if (done) {
            settle({ outcome: "completed", bytes, durationMs: Date.now() - startedAt });
            stream.push(null);
            return;
          }
          bytes += value.byteLength;
          stream.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        },
        (err: unknown) => fail("upstream_error", err instanceof Error ? err : new Error(String(err))),
      );
    },
    destroy(err, callback) {
      settle({ outcome: "client_closed", bytes, durationMs: Date.now() - startedAt });
      reader.cancel().catch(() => undefined);
      callback(err);
    },
  });
  return stream;
}
