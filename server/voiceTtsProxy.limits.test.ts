/** @vitest-environment node */
/**
 * VOICE-1 (docs/backlog/VOICE-1-proxy-hardening.md §3): every voice-service call has a deadline, answers are
 * read up to a cap, and a stream reports how it really ended. The stub voice service counts the bytes the
 * proxy pulls, so "bounded" is measured, not assumed. Limits are passed small so the tests run in milliseconds.
 */
import type { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getVoiceSample: vi.fn(),
  recordSystemVoiceEvent: vi.fn(async () => undefined),
  recordVoiceEnrollmentRequest: vi.fn(),
}));
vi.mock("./voiceSamples", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./voiceSamples")>()),
  getVoiceSample: mocks.getVoiceSample,
}));
vi.mock("./voiceTelemetry", () => ({ recordSystemVoiceEvent: mocks.recordSystemVoiceEvent }));
vi.mock("./observability/metrics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./observability/metrics")>()),
  recordVoiceEnrollmentRequest: mocks.recordVoiceEnrollmentRequest,
}));

import { proxyVoiceEnroll, proxyVoiceSynthesis, proxyVoiceSynthesisStream } from "./voiceTtsProxy";

const BASE = "http://voice.test";
/** A child with no stored enrollment: synthesis uses the reference sample and makes no handle call. */
const CHILD_ID = 424242;
const SHORT = 40;

type Counted = { body: ReadableStream<Uint8Array>; pulled: () => number; cancelled: () => boolean };

/** A body that produces `total` bytes in `chunk`-sized pieces, only when read, and counts what was pulled. */
function countedBody(total: number, chunk: number): Counted {
  let pulled = 0;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (pulled >= total) return controller.close();
        const n = Math.min(chunk, total - pulled);
        pulled += n;
        controller.enqueue(new Uint8Array(n));
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { body, pulled: () => pulled, cancelled: () => cancelled };
}

/** A body that sends its first chunk and then never sends another. */
function stallingBody(): Counted {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(512));
    },
    pull: () => new Promise<void>(() => undefined),
    cancel() {
      cancelled = true;
    },
  });
  return { body, pulled: () => 512, cancelled: () => cancelled };
}

/** A body that keeps sending small chunks every few milliseconds, forever. */
function tricklingBody(): Counted {
  let cancelled = false;
  let timer: NodeJS.Timeout | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      timer = setInterval(() => controller.enqueue(new Uint8Array(64)), 5);
    },
    cancel() {
      cancelled = true;
      clearInterval(timer);
    },
  });
  return { body, pulled: () => 0, cancelled: () => cancelled };
}

/** fetch that answers each path with `answer`, or never answers (until aborted) when it returns null. */
function stubFetch(answer: (path: string) => Response | null): void {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit) => {
      const response = answer(new URL(url).pathname);
      if (response) return Promise.resolve(response);
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason ?? new Error("aborted")));
      });
    }),
  );
}

const audio = (body: BodyInit, type = "audio/wav") => new Response(body, { status: 200, headers: { "content-type": type } });
const failureCodes = () =>
  mocks.recordSystemVoiceEvent.mock.calls.map((c) => (c as unknown[])[1] as { eventType: string; failureCode?: string });

/** Reads a stream to its end and reports how it ended. */
async function drain(stream: Readable): Promise<{ bytes: number; error?: Error }> {
  let bytes = 0;
  try {
    for await (const chunk of stream) bytes += (chunk as Buffer).length;
    return { bytes };
  } catch (error) {
    return { bytes, error: error as Error };
  }
}

beforeEach(() => {
  vi.stubEnv("VOICE_TTS_SERVICE_URL", BASE);
  vi.stubEnv("VOICE_SERVICE_TOKEN", "t".repeat(32));
  mocks.getVoiceSample.mockReset().mockResolvedValue({ buffer: Buffer.from("RIFF"), mime: "audio/wav" });
  mocks.recordSystemVoiceEvent.mockClear();
  mocks.recordVoiceEnrollmentRequest.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("deadlines on every voice-service call (VOICE-1 §2.1)", () => {
  it("synthesis that never answers ends at its deadline as a timeout", async () => {
    stubFetch(() => null);

    const result = await proxyVoiceSynthesis({ childId: CHILD_ID, text: "hello" }, { limits: { synthesizeMs: SHORT } });

    expect(result).toMatchObject({ status: 504 });
    expect(failureCodes()).toContainEqual(expect.objectContaining({ failureCode: "synthesize_timeout" }));
  });

  it("enrollment that never answers ends at its deadline as a timeout", async () => {
    stubFetch(() => null);

    const result = await proxyVoiceEnroll(
      { childId: CHILD_ID, clips: [{ audioBase64: Buffer.from("clip").toString("base64"), mimeType: "audio/wav" }] },
      { limits: { enrollMs: SHORT } },
    );

    expect(result).toMatchObject({ status: 504 });
    expect(failureCodes()).toContainEqual(expect.objectContaining({ failureCode: "enroll_timeout" }));
    expect(mocks.recordVoiceEnrollmentRequest.mock.calls).toEqual([["unreachable"]]);
  });

  it("a stream whose headers never arrive ends at the headers deadline", async () => {
    stubFetch(() => null);

    const result = await proxyVoiceSynthesisStream({ childId: CHILD_ID, text: "hello" }, { limits: { streamHeadersMs: SHORT } });

    expect(result).toMatchObject({ status: 504 });
    expect(failureCodes()).toContainEqual(expect.objectContaining({ eventType: "stream_failed", failureCode: "stream_headers_timeout" }));
  });
});

describe("answers are read up to a cap (VOICE-1 §2.2)", () => {
  it("cancels a synthesis answer larger than the cap and answers 502, without reading the rest", async () => {
    const cap = 256 * 1024;
    const chunk = 16 * 1024;
    const big = countedBody(4 * cap, chunk);
    stubFetch(() => audio(big.body));

    const result = await proxyVoiceSynthesis({ childId: CHILD_ID, text: "hello" }, { limits: { synthesisMaxBytes: cap } });

    expect(result).toMatchObject({ status: 502 });
    expect(big.pulled()).toBeLessThanOrEqual(cap + chunk);
    expect(big.cancelled()).toBe(true);
    expect(failureCodes()).toContainEqual(expect.objectContaining({ failureCode: "response_too_large" }));
  });

  it("returns an answer within the cap whole", async () => {
    stubFetch(() => audio(new Uint8Array(1000)));

    const result = await proxyVoiceSynthesis({ childId: CHILD_ID, text: "hello" }, { limits: { synthesisMaxBytes: 1000 } });

    expect(result).toMatchObject({ contentType: "audio/wav" });
    expect((result as { buffer: Buffer }).buffer.length).toBe(1000);
  });

  it("reads no more than 4 KiB of a 1 MiB error body, and passes on at most 500 characters", async () => {
    const huge = countedBody(1024 * 1024, 1024);
    stubFetch(() => new Response(huge.body, { status: 500 }));

    const result = await proxyVoiceSynthesis({ childId: CHILD_ID, text: "hello" });

    expect(result).toMatchObject({ status: 500 });
    expect((result as { error: string }).error.length).toBeLessThanOrEqual(500);
    expect(huge.pulled()).toBeLessThanOrEqual(4096 + 1024);
  });

  it("rejects a synthesis answer that is not audio", async () => {
    stubFetch(() => audio("<html>login</html>", "text/html"));

    const result = await proxyVoiceSynthesis({ childId: CHILD_ID, text: "hello" });

    expect(result).toMatchObject({ status: 502 });
    expect(failureCodes()).toContainEqual(expect.objectContaining({ failureCode: "bad_content_type" }));
  });
});

describe("a stream reports how it really ended (VOICE-1 §2.3)", () => {
  it("ends a stream that stalls after its first chunk at the idle limit, and cancels the upstream", async () => {
    const stall = stallingBody();
    stubFetch(() => audio(stall.body, "application/octet-stream"));

    const result = await proxyVoiceSynthesisStream({ childId: CHILD_ID, text: "hello" }, { limits: { streamIdleMs: SHORT } });
    const ended = await drain((result as { stream: Readable }).stream);

    expect(ended.error).toBeDefined();
    expect(stall.cancelled()).toBe(true);
    expect(failureCodes()).toContainEqual(expect.objectContaining({ eventType: "stream_failed", failureCode: "stream_idle_timeout" }));
    expect(failureCodes().map((e) => e.eventType)).not.toContain("request_completed");
  });

  it("ends a stream that never finishes at the overall limit", async () => {
    const trickle = tricklingBody();
    stubFetch(() => audio(trickle.body, "application/octet-stream"));

    const result = await proxyVoiceSynthesisStream(
      { childId: CHILD_ID, text: "hello" },
      { limits: { streamIdleMs: 1000, streamTotalMs: 3 * SHORT } },
    );
    const ended = await drain((result as { stream: Readable }).stream);

    expect(ended.error).toBeDefined();
    expect(trickle.cancelled()).toBe(true);
    expect(failureCodes()).toContainEqual(expect.objectContaining({ eventType: "stream_failed", failureCode: "stream_total_timeout" }));
  });

  it("records request_completed when the stream ends, not when its headers arrive", async () => {
    const body = countedBody(10_000, 1000);
    stubFetch(() => audio(body.body, "application/octet-stream"));

    const result = await proxyVoiceSynthesisStream({ childId: CHILD_ID, text: "hello" });
    expect(failureCodes().map((e) => e.eventType)).not.toContain("request_completed");

    const ended = await drain((result as { stream: Readable }).stream);

    expect(ended).toEqual({ bytes: 10_000 });
    const completed = failureCodes().filter((e) => e.eventType === "request_completed");
    expect(completed).toHaveLength(1);
    expect(completed[0]).toEqual(expect.objectContaining({ latencyMs: expect.any(Number) }));
  });
});
